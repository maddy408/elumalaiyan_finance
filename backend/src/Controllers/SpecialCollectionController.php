<?php
namespace App\Controllers;

use App\Auth\Guard;
use App\Core\Database;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Services\CollectionService;
use App\Support\BusinessDate;

class SpecialCollectionController
{
    /** GET /api/special-collections/search?q=... */
    public function search(Request $req): void
    {
        Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        $q = trim((string)($req->queryParam('q') ?? ''));
        $where = ['c.deleted_at IS NULL', 'c.parent_customer_id IS NULL'];
        $params = [];
        if ($q !== '') {
            $where[] = '(c.name LIKE :q OR c.customer_code LIKE :q OR c.mobile LIKE :q)';
            $params['q'] = "%$q%";
        }
        $rows = $db->fetchAll(
            "SELECT c.id, c.customer_code, c.name, c.mobile,
                    (SELECT COUNT(*) FROM customers ch WHERE ch.parent_customer_id = c.id AND ch.deleted_at IS NULL) AS linked_count
             FROM customers c
             WHERE " . implode(' AND ', $where) . "
             ORDER BY linked_count DESC, c.name ASC
             LIMIT 20",
            $params
        );
        Response::ok($rows);
    }

    /** GET /api/special-collections/nominee/{id}/basket */
    public function nomineeBasket(Request $req, array $args): void
    {
        $user = Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        $nomineeId = (int)$args['id'];
        [$scopeSql, $sp] = Guard::loanScopeSql($user, 'l');

        $customers = $db->fetchAll(
            "SELECT id, customer_code, name, mobile FROM customers
             WHERE (id = :nid OR parent_customer_id = :nid2) AND deleted_at IS NULL
             ORDER BY (id = :nid3) DESC, id ASC",
            ['nid' => $nomineeId, 'nid2' => $nomineeId, 'nid3' => $nomineeId]
        );
        if (!$customers) {
            Response::ok([]);
            return;
        }
        $custIds = array_map(fn($c) => (int)$c['id'], $customers);
        $inSql = implode(',', $custIds);

        $loans = $db->fetchAll(
            "SELECT l.id AS loan_id, l.code AS loan_code, l.customer_id, c.name AS customer_name, c.customer_code, c.mobile,
                    l.installment_amount, l.frequency
             FROM loans_or_chits l
             JOIN customers c ON c.id = l.customer_id
             WHERE l.customer_id IN ($inSql) AND l.status = 'active' AND l.deleted_at IS NULL AND $scopeSql
             ORDER BY (l.customer_id = :nid) DESC, c.name ASC, l.id ASC",
            $sp + ['nid' => $nomineeId]
        );

        $items = [];
        foreach ($loans as $l) {
            $dues = $db->fetchAll(
                "SELECT id, installment_no, due_date, payable_amount, paid_amount, balance_amount, status
                 FROM installments
                 WHERE loan_id = :lid AND balance_amount > 0
                 ORDER BY installment_no ASC",
                ['lid' => $l['loan_id']]
            );
            if (!$dues) continue;
            $outstanding = array_sum(array_map(fn($d) => (float)$d['balance_amount'], $dues));
            $items[] = [
                'loan_id' => (int)$l['loan_id'],
                'loan_code' => $l['loan_code'],
                'customer_id' => (int)$l['customer_id'],
                'customer_code' => $l['customer_code'],
                'customer_name' => $l['customer_name'],
                'mobile' => $l['mobile'],
                'outstanding' => round($outstanding, 2),
                'due_installments' => $dues,
            ];
        }

        Response::ok($items);
    }

    /** GET /api/special-collections/batches */
    public function batches(Request $req): void
    {
        Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        $rows = $db->fetchAll(
            "SELECT b.*, c.name AS nominee_name, pm.name AS payment_mode_name, pm.code AS payment_mode_code,
                    u.name AS collected_by_name
             FROM collection_batches b
             LEFT JOIN customers c ON c.id = b.nominee_customer_id
             LEFT JOIN payment_modes pm ON pm.id = b.payment_mode_id
             LEFT JOIN users u ON u.id = b.collected_by
             ORDER BY b.id DESC
             LIMIT 50"
        );
        Response::ok($rows);
    }

    /** POST /api/special-collections/submit */
    public function submit(Request $req): void
    {
        $user = Guard::authorize($req, 'collection.create');
        $db = Database::instance();
        $body = $req->body;

        $items = $body['items'] ?? [];
        if (!is_array($items) || count($items) === 0) {
            throw HttpException::validation(['items' => ['Collection basket is empty.']]);
        }

        $paymentDate = $body['payment_date'] ?? BusinessDate::fmt(BusinessDate::today());
        $modeId = (int)($body['payment_mode_id'] ?? 1);
        $accountId = (int)($body['account_id'] ?? 1);
        $nomineeId = !empty($body['nominee_customer_id']) ? (int)$body['nominee_customer_id'] : null;
        $remarks = $body['remarks'] ?? null;

        $batchCode = 'BULK-' . time() . '-' . rand(1000, 9999);

        $result = $db->transaction(function ($db) use ($user, $items, $paymentDate, $modeId, $accountId, $nomineeId, $remarks, $batchCode) {
            $batchId = $db->insert('collection_batches', [
                'batch_code' => $batchCode,
                'nominee_customer_id' => $nomineeId,
                'payment_date' => $paymentDate,
                'payment_mode_id' => $modeId,
                'account_id' => $accountId,
                'total_amount' => '0.00',
                'cash_amount' => '0.00',
                'upi_amount' => '0.00',
                'accounts_count' => count($items),
                'remarks' => $remarks,
                'status' => 'posted',
                'collected_by' => $user['id'],
                'created_at' => BusinessDate::utcNow(),
                'updated_at' => BusinessDate::utcNow(),
            ]);

            $totalAmt = 0.0;
            foreach ($items as $it) {
                $loanId = (int)($it['loan_id'] ?? 0);
                $instIds = $it['installment_ids'] ?? [];
                $paying = (float)($it['paying_amount'] ?? 0);
                $fine = (float)($it['doc_charges'] ?? 0);
                if ($loanId <= 0 || empty($instIds) || ($paying <= 0 && $fine <= 0)) {
                    continue;
                }
                $col = CollectionService::record($user, [
                    'loan_id' => $loanId,
                    'installment_ids' => $instIds,
                    'collection_date' => $paymentDate,
                    'amount' => $paying,
                    'fine_amount' => $fine,
                    'payment_mode_id' => $modeId,
                    'account_id' => $accountId,
                    'remarks' => trim(($remarks ? $remarks . ' | ' : '') . "Batch $batchCode"),
                ]);
                $db->update('collections', ['batch_id' => $batchId], 'id = :id', ['id' => $col['id']]);
                $totalAmt += $paying + $fine;
            }

            $db->update('collection_batches', [
                'total_amount' => number_format($totalAmt, 2, '.', ''),
                'cash_amount' => number_format($totalAmt, 2, '.', ''),
                'updated_at' => BusinessDate::utcNow(),
            ], 'id = :id', ['id' => $batchId]);

            return ['batch_id' => $batchId, 'batch_code' => $batchCode, 'total_amount' => $totalAmt];
        });

        Response::created($result, 'Bulk collection recorded');
    }

    /** POST /api/special-collections/batches/{id}/cancel */
    public function cancelBatch(Request $req, array $args): void
    {
        $user = Guard::authorize($req, 'collection.cancel');
        $db = Database::instance();
        $batchId = (int)$args['id'];

        $cols = $db->fetchAll(
            "SELECT id FROM collections WHERE batch_id = :bid AND status = 'posted' AND deleted_at IS NULL",
            ['bid' => $batchId]
        );
        foreach ($cols as $c) {
            CollectionService::cancel($user, (int)$c['id'], 'Bulk batch cancelled');
        }
        $db->update('collection_batches', [
            'status' => 'cancelled',
            'updated_at' => BusinessDate::utcNow(),
        ], 'id = :id', ['id' => $batchId]);

        Response::ok(null, 'Batch cancelled');
    }
}
