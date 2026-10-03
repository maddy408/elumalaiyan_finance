<?php
namespace App\Controllers;

use App\Auth\Guard;
use App\Core\Database;
use App\Core\ListQuery;
use App\Core\Request;
use App\Core\Response;
use App\Support\Xlsx;

/**
 * Unified transaction ledger: every collection / distribution / expense /
 * office-income record as one searchable, filterable, paginated list.
 *
 * Money IN (credit): collections, office income.
 * Money OUT (debit): distributions, expenses.
 *
 * Built on the exact same UNION the "Financial Account Report"
 * (ReportController::rptFinancialLedger) already uses, so the two stay
 * consistent by construction - this endpoint just exposes that same data as
 * a plain paginated list instead of a running-balance report.
 *
 * Scope: collections/distributions are loan-scoped (an employee only sees
 * their own assigned chits' transactions, same as every other screen).
 * Expenses/office income are organization-wide and have no loan to scope by,
 * so - matching rptFinancialLedger - they're included only for an
 * unrestricted (admin) caller.
 */
class TransactionController
{
    private const TYPE_LABEL = ['collection' => 'Collection', 'distribution' => 'Distribution', 'expense' => 'Expense', 'income' => 'Income'];

    /** @return array{0:string,1:array} [unionSql, params] */
    private function union(array $user): array
    {
        $unrestricted = Guard::scopeIsUnrestricted($user);
        [$scRaw, $sp] = Guard::loanScopeSql($user, 'l');
        $sc = ' AND ' . $scRaw;
        $params = [];

        $parts = [];
        $parts[] = "SELECT col.id AS oid, 'collection' AS txn_type, col.collection_date AS txn_date,
                           col.receipt_no AS transaction_no, col.total_amount AS amount, 'credit' AS direction,
                           acc.name AS account_name, acc.type AS account_type,
                           cu.name AS customer_name, l.code AS chit_code, col.remarks AS remarks,
                           CASE col.status WHEN 'posted' THEN 'posted' ELSE 'cancelled' END AS status,
                           u.name AS created_by_name
                    FROM collections col
                    JOIN loans_or_chits l ON l.id = col.loan_id
                    JOIN customers cu ON cu.id = col.customer_id
                    LEFT JOIN accounts acc ON acc.id = col.account_id
                    LEFT JOIN users u ON u.id = col.collected_by
                    WHERE col.deleted_at IS NULL $sc";
        $params += $sp;

        [$sc2Raw, $sp2] = Guard::loanScopeSql($user, 'l');
        $sc2 = ' AND ' . $sc2Raw;
        $parts[] = "SELECT d.id AS oid, 'distribution' AS txn_type, d.distributed_date AS txn_date,
                           CONCAT('DIST-', d.id) AS transaction_no, d.amount AS amount, 'debit' AS direction,
                           acc.name AS account_name, acc.type AS account_type,
                           cu.name AS customer_name, l.code AS chit_code, d.remarks AS remarks,
                           CASE d.status WHEN 'active' THEN 'posted' ELSE 'cancelled' END AS status,
                           u.name AS created_by_name
                    FROM distributions d
                    JOIN loans_or_chits l ON l.id = d.loan_id
                    JOIN customers cu ON cu.id = d.customer_id
                    LEFT JOIN accounts acc ON acc.id = d.account_id
                    LEFT JOIN users u ON u.id = d.created_by
                    WHERE d.deleted_at IS NULL $sc2";
        foreach ($sp2 as $k => $v) { $params[$k] = $v; }

        if ($unrestricted) {
            $parts[] = "SELECT ex.id AS oid, 'expense' AS txn_type, ex.expense_date AS txn_date,
                               CONCAT('EXP-', ex.id) AS transaction_no, ex.amount AS amount, 'debit' AS direction,
                               acc.name AS account_name, acc.type AS account_type,
                               NULL AS customer_name, NULL AS chit_code, ex.remarks AS remarks,
                               CASE ex.status WHEN 'active' THEN 'posted' ELSE 'cancelled' END AS status,
                               u.name AS created_by_name
                        FROM expenses ex
                        LEFT JOIN accounts acc ON acc.id = ex.account_id
                        LEFT JOIN users u ON u.id = ex.created_by
                        WHERE ex.deleted_at IS NULL";
            $parts[] = "SELECT oi.id AS oid, 'income' AS txn_type, oi.received_date AS txn_date,
                               CONCAT('INC-', oi.id) AS transaction_no, oi.amount AS amount, 'credit' AS direction,
                               acc.name AS account_name, acc.type AS account_type,
                               NULL AS customer_name, NULL AS chit_code, oi.remarks AS remarks,
                               CASE oi.status WHEN 'active' THEN 'posted' ELSE 'cancelled' END AS status,
                               u.name AS created_by_name
                        FROM office_income oi
                        LEFT JOIN accounts acc ON acc.id = oi.account_id
                        LEFT JOIN users u ON u.id = oi.created_by
                        WHERE oi.deleted_at IS NULL";
        }

        return [implode(' UNION ALL ', array_map(fn ($s) => "($s)", $parts)), $params];
    }

    /** @return array{0:string,1:array} [whereSql, params] applied OUTSIDE the union (alias "t") */
    private function filters(Request $req): array
    {
        $where = ['1=1'];
        $params = [];
        if (($q = ListQuery::search($req)) !== '') {
            $where[] = '(t.customer_name LIKE :q OR t.chit_code LIKE :q OR t.transaction_no LIKE :q OR t.remarks LIKE :q)';
            $params['q'] = "%$q%";
        }
        if ($tt = $req->queryParam('txn_type'))   { $where[] = 't.txn_type = :tt'; $params['tt'] = $tt; }
        if ($dir = $req->queryParam('direction')) { $where[] = 't.direction = :dir'; $params['dir'] = $dir; }
        if ($st  = $req->queryParam('status'))    { $where[] = 't.status = :st'; $params['st'] = $st; }
        if ($from = $req->queryParam('date_from')) { $where[] = 't.txn_date >= :df'; $params['df'] = $from; }
        if ($to   = $req->queryParam('date_to'))   { $where[] = 't.txn_date <= :dt'; $params['dt'] = $to; }
        return [implode(' AND ', $where), $params];
    }

    /** GET /api/transactions */
    public function index(Request $req): void
    {
        $user = Guard::authorize($req, 'transactions.view');
        $db = Database::instance();

        [$union, $unionParams] = $this->union($user);
        [$whereSql, $filterParams] = $this->filters($req);
        $params = $unionParams + $filterParams;

        $base = "FROM ($union) t WHERE $whereSql";
        $total = (int) $db->scalar("SELECT COUNT(*) $base", $params);

        $summaryRow = $db->fetch(
            "SELECT COALESCE(SUM(CASE WHEN direction='credit' THEN amount ELSE 0 END),0) AS total_credit,
                    COALESCE(SUM(CASE WHEN direction='debit'  THEN amount ELSE 0 END),0) AS total_debit
             $base",
            $params
        );

        $order = ListQuery::orderBy($req, ['txn_date' => 't.txn_date', 'amount' => 't.amount'], 't.txn_date DESC, t.oid DESC');
        $perPage = ListQuery::perPage($req);
        $offset = ListQuery::offset($req);

        $rows = $db->fetchAll(
            "SELECT t.* $base ORDER BY $order LIMIT $perPage OFFSET $offset",
            $params
        );
        foreach ($rows as &$r) {
            $r['id'] = $r['txn_type'] . '-' . $r['oid'];
            unset($r['oid']);
        }
        unset($r);

        Response::ok($rows, 'OK', [
            'total'       => $total,
            'page'        => ListQuery::page($req),
            'per_page'    => $perPage,
            'total_pages' => $perPage > 0 ? (int) ceil($total / $perPage) : 1,
            'summary'     => [
                'total_credit' => number_format((float) $summaryRow['total_credit'], 2, '.', ''),
                'total_debit'  => number_format((float) $summaryRow['total_debit'], 2, '.', ''),
            ],
        ]);
    }

    /** GET /api/transactions/export */
    public function export(Request $req): void
    {
        $user = Guard::authorize($req, 'transactions.export');
        $db = Database::instance();

        [$union, $unionParams] = $this->union($user);
        [$whereSql, $filterParams] = $this->filters($req);
        $params = $unionParams + $filterParams;

        $rows = $db->fetchAll(
            "SELECT t.* FROM ($union) t WHERE $whereSql ORDER BY t.txn_date DESC, t.oid DESC",
            $params
        );

        $tCredit = 0.0; $tDebit = 0.0;
        $out = [];
        foreach ($rows as $r) {
            $amt = (float) $r['amount'];
            if ($r['direction'] === 'credit') { $tCredit += $amt; } else { $tDebit += $amt; }
            $out[] = [
                $r['txn_date'], self::TYPE_LABEL[$r['txn_type']] ?? $r['txn_type'], $r['transaction_no'],
                $r['direction'] === 'credit' ? $amt : -$amt,
                $r['account_name'] ? ($r['account_name'] . ' (' . $r['account_type'] . ')') : '',
                $r['customer_name'] ?: '', $r['chit_code'] ?: '',
                $r['status'] === 'posted' ? 'Completed' : ucfirst($r['status']),
                $r['remarks'] ?: '', $r['created_by_name'] ?: '',
            ];
        }

        Xlsx::stream(
            'transactions_' . date('Ymd_His') . '.xlsx',
            ['Date', 'Type', 'Txn No', 'Amount', 'Account', 'Customer', 'Chit', 'Status', 'Remarks', 'By'],
            $out,
            [
                ['Financial Transaction Ledger', 'generated ' . date('Y-m-d H:i')],
                ['Total credit', round($tCredit, 2)],
                ['Total debit', round($tDebit, 2)],
                ['Net', round($tCredit - $tDebit, 2)],
            ],
            [0 => 'date', 3 => 'number']
        );
    }
}
