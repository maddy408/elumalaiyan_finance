<?php
namespace App\Controllers;

use App\Auth\Guard;
use App\Core\Database;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Support\BusinessDate;

class MonthlyGroupController
{
    /** GET /api/monthly-groups */
    public function index(Request $req): void
    {
        Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        $q = trim((string)($req->queryParam('q') ?? ''));

        $where = '1=1';
        $params = [];
        if ($q !== '') {
            $where = '(g.group_name LIKE :q OR l.code LIKE :q)';
            $params['q'] = "%$q%";
        }

        $groups = $db->fetchAll(
            "SELECT g.*, l.code AS chit_code, l.principal_amount, l.installment_amount,
                    (SELECT COUNT(*) FROM chit_group_members m WHERE m.group_id = g.id) AS members_count
             FROM chit_groups g
             LEFT JOIN loans_or_chits l ON l.id = g.loan_id
             WHERE $where
             ORDER BY g.id DESC",
            $params
        );

        Response::ok($groups);
    }

    /** POST /api/monthly-groups */
    public function store(Request $req): void
    {
        $user = Guard::authorize($req, 'collection.create');
        $db = Database::instance();
        $body = $req->body;

        $groupName = trim((string)($body['group_name'] ?? ''));
        if ($groupName === '') {
            throw HttpException::validation(['group_name' => ['Group name is required.']]);
        }
        $loanId = !empty($body['loan_id']) ? (int)$body['loan_id'] : null;
        $memberIds = array_values(array_unique(array_filter(array_map('intval', (array)($body['member_ids'] ?? [])), fn($x) => $x > 0)));

        $groupId = $db->transaction(function ($db) use ($groupName, $loanId, $memberIds, $user) {
            $gid = $db->insert('chit_groups', [
                'group_name' => $groupName,
                'loan_id'    => $loanId,
                'created_by' => $user['id'],
                'created_at' => BusinessDate::utcNow(),
                'updated_at' => BusinessDate::utcNow(),
            ]);
            $templateLoan = $loanId ? $db->fetch('SELECT * FROM loans_or_chits WHERE id = :id AND deleted_at IS NULL', ['id' => $loanId]) : null;
            foreach ($memberIds as $cid) {
                $memberLoanId = null;
                if ($templateLoan) {
                    if ((int)$templateLoan['customer_id'] === $cid) {
                        $memberLoanId = (int)$templateLoan['id'];
                    } else {
                        $memberLoanId = self::cloneLoanForCustomer($db, $templateLoan, $cid, (int)$user['id']);
                    }
                }
                $db->insert('chit_group_members', [
                    'group_id'    => $gid,
                    'customer_id' => $cid,
                    'loan_id'     => $memberLoanId,
                    'created_at'  => BusinessDate::utcNow(),
                ]);
            }
            return $gid;
        });

        Response::created(['id' => $groupId, 'group_name' => $groupName], 'Group created');
    }

    /** PUT /api/monthly-groups/{id} */
    public function update(Request $req, array $args): void
    {
        $user = Guard::authorize($req, 'collection.create');
        $db = Database::instance();
        $id = (int)$args['id'];
        $body = $req->body;

        $groupName = trim((string)($body['group_name'] ?? ''));
        if ($groupName === '') {
            throw HttpException::validation(['group_name' => ['Group name is required.']]);
        }
        $loanId = !empty($body['loan_id']) ? (int)$body['loan_id'] : null;
        $memberIds = array_values(array_unique(array_filter(array_map('intval', (array)($body['member_ids'] ?? [])), fn($x) => $x > 0)));

        $db->transaction(function ($db) use ($id, $groupName, $loanId, $memberIds, $user) {
            $db->update('chit_groups', [
                'group_name' => $groupName,
                'loan_id'    => $loanId,
                'updated_at' => BusinessDate::utcNow(),
            ], 'id = :id', ['id' => $id]);

            $existingRows = $db->fetchAll('SELECT customer_id, loan_id FROM chit_group_members WHERE group_id = :id', ['id' => $id]);
            $existingMap = [];
            foreach ($existingRows as $er) {
                $existingMap[(int)$er['customer_id']] = $er['loan_id'] ? (int)$er['loan_id'] : null;
            }
            $templateLoan = $loanId ? $db->fetch('SELECT * FROM loans_or_chits WHERE id = :id AND deleted_at IS NULL', ['id' => $loanId]) : null;

            $db->run('DELETE FROM chit_group_members WHERE group_id = :id', ['id' => $id]);
            foreach ($memberIds as $cid) {
                $memberLoanId = $existingMap[$cid] ?? null;
                if (!$memberLoanId && $templateLoan) {
                    if ((int)$templateLoan['customer_id'] === $cid) {
                        $memberLoanId = (int)$templateLoan['id'];
                    } else {
                        $memberLoanId = self::cloneLoanForCustomer($db, $templateLoan, $cid, (int)$user['id']);
                    }
                }
                $db->insert('chit_group_members', [
                    'group_id'    => $id,
                    'customer_id' => $cid,
                    'loan_id'     => $memberLoanId,
                    'created_at'  => BusinessDate::utcNow(),
                ]);
            }
        });

        Response::ok(['id' => $id, 'group_name' => $groupName], 'Group updated');
    }

    /** GET /api/monthly-groups/{id}/members */
    public function members(Request $req, array $args): void
    {
        Guard::authorize($req, 'collection.view');
        $db = Database::instance();
        $groupId = (int)$args['id'];

        $group = $db->fetch(
            "SELECT g.*, l.code AS chit_code, l.principal_amount, l.installment_amount
             FROM chit_groups g
             LEFT JOIN loans_or_chits l ON l.id = g.loan_id
             WHERE g.id = :id",
            ['id' => $groupId]
        );
        if (!$group) {
            throw HttpException::notFound('Group not found');
        }

        $members = $db->fetchAll(
            "SELECT c.id AS customer_id, c.customer_code, c.name AS customer_name, c.mobile, c.location,
                    l.id AS loan_id, l.code AS chit_code, l.installment_amount,
                    (SELECT COALESCE(SUM(i.balance_amount), 0) FROM installments i WHERE i.loan_id = l.id AND i.balance_amount > 0) AS pending_due,
                    (SELECT i.id FROM installments i WHERE i.loan_id = l.id AND i.balance_amount > 0 ORDER BY i.installment_no ASC LIMIT 1) AS next_due_id
             FROM chit_group_members m
             JOIN customers c ON c.id = m.customer_id AND c.deleted_at IS NULL
             LEFT JOIN loans_or_chits l ON l.id = COALESCE(
                 m.loan_id,
                 (SELECT l2.id FROM loans_or_chits l2
                  WHERE l2.customer_id = c.id AND l2.deleted_at IS NULL
                  ORDER BY (l2.status = 'active') DESC, l2.id DESC LIMIT 1)
             ) AND l.deleted_at IS NULL
             WHERE m.group_id = :gid
             ORDER BY c.name ASC",
            ['gid' => $groupId]
        );

        Response::ok([
            'group'   => $group,
            'members' => $members,
        ]);
    }

    /** DELETE /api/monthly-groups/{id} */
    public function destroy(Request $req, array $args): void
    {
        Guard::authorize($req, 'collection.create');
        $db = Database::instance();
        $id = (int)$args['id'];
        $db->run('DELETE FROM chit_group_members WHERE group_id = :id', ['id' => $id]);
        $db->run('DELETE FROM chit_groups WHERE id = :id', ['id' => $id]);
        Response::ok(null, 'Group deleted');
    }

    private static function cloneLoanForCustomer(Database $db, array $tpl, int $customerId, int $userId): int
    {
        $cust = $db->fetch('SELECT address_line1, location FROM customers WHERE id = :id', ['id' => $customerId]);
        $nextId = (int)$db->scalar('SELECT COALESCE(MAX(id), 0) + 1 FROM loans_or_chits');
        $code = 'EF-' . $nextId;
        while ($db->scalar('SELECT 1 FROM loans_or_chits WHERE code = :c', ['c' => $code])) {
            $nextId++;
            $code = 'EF-' . $nextId;
        }
        $newLoanId = $db->insert('loans_or_chits', [
            'customer_id'        => $customerId,
            'code'               => $code,
            'location'           => $cust['location'] ?: ($cust['address_line1'] ?? null),
            'principal_amount'   => $tpl['principal_amount'],
            'installment_amount' => $tpl['installment_amount'],
            'initial_emi_amount' => $tpl['initial_emi_amount'] ?? $tpl['installment_amount'],
            'emi_amount'         => $tpl['emi_amount'] ?? $tpl['installment_amount'],
            'tenure'             => $tpl['tenure'],
            'frequency'          => $tpl['frequency'],
            'schedule_type'      => $tpl['schedule_type'],
            'due_date_mode'      => $tpl['due_date_mode'] ?? 'auto',
            'schedule_config'    => $tpl['schedule_config'] ?? '{}',
            'start_date'         => $tpl['start_date'],
            'status'             => 'active',
            'created_by'         => $userId,
            'created_at'         => BusinessDate::utcNow(),
            'updated_at'         => BusinessDate::utcNow(),
        ]);
        \App\Services\ScheduleService::generate($newLoanId);
        return $newLoanId;
    }
}
