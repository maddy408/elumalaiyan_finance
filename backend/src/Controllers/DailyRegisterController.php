<?php
namespace App\Controllers;

use App\Auth\Guard;
use App\Core\Database;
use App\Core\ListQuery;
use App\Core\Request;
use App\Core\Response;
use App\Support\BusinessDate;
use App\Support\Money;

class DailyRegisterController
{
    /** GET /api/daily-register (also supports ?frequency=daily|weekly|monthly) */
    public function index(Request $req): void
    {
        $freq = strtolower((string) $req->queryParam('frequency', 'daily'));
        if (!in_array($freq, ['daily', 'weekly', 'monthly'], true)) {
            $freq = 'daily';
        }
        $this->registerByFrequency($req, $freq);
    }

    /** GET /api/weekly-register */
    public function weekly(Request $req): void
    {
        $this->registerByFrequency($req, 'weekly');
    }

    /** GET /api/monthly-register */
    public function monthly(Request $req): void
    {
        $this->registerByFrequency($req, 'monthly');
    }

    private function registerByFrequency(Request $req, string $frequency): void
    {
        $user = Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        [$scopeSql, $sp] = Guard::loanScopeSql($user, 'l');

        // Optional combined month + installment filter (?month_due=YYYY-MM|N or ?month=YYYY-MM&installment_no=N)
        $filterMonth = null;
        $filterInstNo = null;
        $monthDue = trim((string) $req->queryParam('month_due', ''));
        if ($monthDue !== '' && str_contains($monthDue, '|')) {
            [$mPart, $nPart] = explode('|', $monthDue, 2);
            if (preg_match('/^\d{4}-\d{2}$/', $mPart) && ctype_digit($nPart) && (int) $nPart > 0) {
                $filterMonth = $mPart;
                $filterInstNo = (int) $nPart;
            }
        } else {
            $mParam = trim((string) $req->queryParam('month', ''));
            $nParam = trim((string) $req->queryParam('installment_no', ''));
            if (preg_match('/^\d{4}-\d{2}$/', $mParam) && ctype_digit($nParam) && (int) $nParam > 0) {
                $filterMonth = $mParam;
                $filterInstNo = (int) $nParam;
            }
        }

        // Collect all distinct Month Name – தவணை Number options across active chits of this frequency
        $optRows = $db->fetchAll(
            "SELECT l.id AS loan_id, l.start_date,
                    (SELECT MIN(i2.due_date) FROM installments i2 WHERE i2.loan_id = l.id) AS first_due_date,
                    i.installment_no, i.due_date
             FROM loans_or_chits l
             JOIN installments i ON i.loan_id = l.id
             WHERE l.frequency = :freq AND l.status = 'active' AND l.deleted_at IS NULL AND $scopeSql
             ORDER BY i.installment_no ASC",
            $sp + ['freq' => $frequency]
        );

        $optionMap = [];
        $loanStartCache = [];
        foreach ($optRows as $r) {
            $lid = (int) $r['loan_id'];
            if (!isset($loanStartCache[$lid])) {
                $anchor = $r['first_due_date'] ?: $r['start_date'];
                $loanStartCache[$lid] = new \DateTimeImmutable(substr((string) $anchor, 0, 7) . '-01');
            }
            $n = (int) $r['installment_no'];
            if ($n <= 0) {
                continue;
            }
            $offset = $n - 1;
            $dt = $loanStartCache[$lid]->modify("+$offset months");
            $ym = $dt->format('Y-m');
            $monthName = $dt->format('F Y');
            $key = $ym . '|' . $n;
            if (!isset($optionMap[$key])) {
                $optionMap[$key] = [
                    'value'          => $key,
                    'month'          => $ym,
                    'month_label'    => $monthName,
                    'installment_no' => $n,
                    'label'          => $monthName . ' – தவணை ' . $n,
                ];
            }
        }
        $monthDueOptions = array_values($optionMap);
        usort($monthDueOptions, static function (array $a, array $b): int {
            $cmp = strcmp($a['month'], $b['month']);
            return $cmp !== 0 ? $cmp : ($a['installment_no'] <=> $b['installment_no']);
        });

        $q = ListQuery::search($req);
        $where = ['l.frequency = :freq', "l.status = 'active'", 'l.deleted_at IS NULL', $scopeSql];
        $params = $sp + ['freq' => $frequency];
        if ($q !== '') {
            $where[] = '(c.name LIKE :q OR c.customer_code LIKE :q OR l.code LIKE :q OR c.mobile LIKE :q OR c.location LIKE :q)';
            $params['q'] = "%$q%";
        }
        if ($loc = trim((string) $req->queryParam('location', ''))) {
            $where[] = "COALESCE(NULLIF(c.location,''), l.location) = :loc";
            $params['loc'] = $loc;
        }

        $loans = $db->fetchAll(
            "SELECT l.id, l.code, l.principal_amount, l.installment_amount, l.tenure, l.frequency, l.start_date,
                    c.id AS customer_id, c.name AS customer_name, c.customer_code, c.mobile,
                    COALESCE(NULLIF(c.location,''), l.location) AS location,
                    (SELECT COALESCE(SUM(i.paid_amount),0) FROM installments i WHERE i.loan_id = l.id) AS total_paid,
                    (SELECT COALESCE(SUM(i.balance_amount),0) FROM installments i WHERE i.loan_id = l.id) AS outstanding
             FROM loans_or_chits l
             JOIN customers c ON c.id = l.customer_id
             WHERE " . implode(' AND ', $where) . "
             ORDER BY l.id ASC",
            $params
        );

        $filteredLoans = [];
        foreach ($loans as $l) {
            $l['installments'] = $db->fetchAll(
                "SELECT i.id, i.installment_no, i.due_date, i.payable_amount, i.paid_amount, i.balance_amount, i.status, i.last_paid_date,
                        (SELECT GROUP_CONCAT(DISTINCT NULLIF(c.bill_no, '') ORDER BY c.id SEPARATOR ', ')
                         FROM collection_allocations ca
                         JOIN collections c ON c.id = ca.collection_id
                         WHERE ca.installment_id = i.id AND c.status = 'posted' AND c.deleted_at IS NULL) AS bill_no
                 FROM installments i
                 WHERE i.loan_id = :lid
                 ORDER BY i.installment_no ASC",
                ['lid' => $l['id']]
            );

            // Map each installment to its month calculated from the chit's own starting month
            $firstDue = $l['installments'][0]['due_date'] ?? $l['start_date'];
            $startMonthDt = new \DateTimeImmutable(substr((string) $firstDue, 0, 7) . '-01');
            $matchedInst = null;
            foreach ($l['installments'] as &$inst) {
                $n = (int) $inst['installment_no'];
                $offset = max(0, $n - 1);
                $dt = $startMonthDt->modify("+$offset months");
                $inst['month_ym'] = $dt->format('Y-m');
                $inst['month_label'] = $dt->format('F Y');
                $inst['month_due_label'] = $inst['month_label'] . ' – தவணை ' . $n;
                if ($filterMonth !== null && $filterInstNo !== null
                    && $inst['month_ym'] === $filterMonth && $n === $filterInstNo) {
                    $matchedInst = $inst;
                }
            }
            unset($inst);

            // If a month/installment filter is active and this chit does not have it, exclude it
            if ($filterMonth !== null && $filterInstNo !== null && $matchedInst === null) {
                continue;
            }

            $l['selected_installment'] = $matchedInst;
            $l['next_due'] = null;
            foreach ($l['installments'] as $inst) {
                if ((float) $inst['balance_amount'] > 0) {
                    $l['next_due'] = $inst;
                    break;
                }
            }

            $collections = $db->fetchAll(
                "SELECT col.id, col.receipt_no, col.bill_no, col.collection_date, col.amount, col.fine_amount, col.total_amount,
                        col.payment_mode_id, pm.name AS payment_mode, pm.code AS payment_mode_code,
                        col.account_id, col.cash_amount, col.upi_amount, col.reference_no, col.remarks,
                        GROUP_CONCAT(DISTINCT i.installment_no ORDER BY i.installment_no SEPARATOR ', ') AS due_nos
                 FROM collections col
                 LEFT JOIN payment_modes pm ON pm.id = col.payment_mode_id
                 LEFT JOIN collection_allocations ca ON ca.collection_id = col.id
                 LEFT JOIN installments i ON i.id = ca.installment_id
                 WHERE col.loan_id = :lid AND col.status = 'posted' AND col.deleted_at IS NULL
                 GROUP BY col.id
                 ORDER BY col.collection_date ASC, col.id ASC",
                ['lid' => $l['id']]
            );
            $running = '0.00';
            foreach ($collections as &$col) {
                $running = Money::add($running, $col['amount']);
                $col['running_total'] = $running;
            }
            unset($col);
            $l['collections'] = $collections;
            $filteredLoans[] = $l;
        }

        Response::ok([
            'today'             => BusinessDate::fmt(BusinessDate::today()),
            'month_due_options' => $monthDueOptions,
            'loans'             => $filteredLoans,
        ]);
    }
}
