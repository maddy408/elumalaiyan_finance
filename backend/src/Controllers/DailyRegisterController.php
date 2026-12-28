<?php
namespace App\Controllers;

use App\Auth\Guard;
use App\Core\Database;
use App\Core\ListQuery;
use App\Core\Request;
use App\Core\Response;
use App\Support\BusinessDate;

class DailyRegisterController
{
    /** GET /api/daily-register */
    public function index(Request $req): void
    {
        $user = Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        [$scopeSql, $sp] = Guard::loanScopeSql($user, 'l');

        $q = ListQuery::search($req);
        $where = ["l.frequency = 'daily'", "l.status = 'active'", 'l.deleted_at IS NULL', $scopeSql];
        $params = $sp;
        if ($q !== '') {
            $where[] = '(c.name LIKE :q OR c.customer_code LIKE :q OR l.code LIKE :q OR c.mobile LIKE :q)';
            $params['q'] = "%$q%";
        }

        $loans = $db->fetchAll(
            "SELECT l.id, l.code, l.principal_amount, l.installment_amount, l.tenure, l.start_date,
                    c.id AS customer_id, c.name AS customer_name, c.customer_code, c.mobile,
                    (SELECT COALESCE(SUM(i.paid_amount),0) FROM installments i WHERE i.loan_id = l.id) AS total_paid,
                    (SELECT COALESCE(SUM(i.balance_amount),0) FROM installments i WHERE i.loan_id = l.id) AS outstanding
             FROM loans_or_chits l
             JOIN customers c ON c.id = l.customer_id
             WHERE " . implode(' AND ', $where) . "
             ORDER BY l.id ASC",
            $params
        );

        foreach ($loans as &$l) {
            $l['installments'] = $db->fetchAll(
                "SELECT i.id, i.installment_no, i.due_date, i.payable_amount, i.paid_amount, i.balance_amount, i.status, i.last_paid_date,
                        (SELECT COALESCE(NULLIF(c.bill_no, ''), c.receipt_no)
                         FROM collection_allocations ca
                         JOIN collections c ON c.id = ca.collection_id
                         WHERE ca.installment_id = i.id
                         ORDER BY c.id DESC LIMIT 1) AS bill_no
                 FROM installments i
                 WHERE i.loan_id = :lid
                 ORDER BY i.installment_no ASC",
                ['lid' => $l['id']]
            );
            $l['next_due'] = null;
            foreach ($l['installments'] as $inst) {
                if ((float) $inst['balance_amount'] > 0) {
                    $l['next_due'] = $inst;
                    break;
                }
            }
        }
        unset($l);

        Response::ok([
            'today' => BusinessDate::fmt(BusinessDate::today()),
            'loans' => $loans,
        ]);
    }
}
