<?php
namespace App\Controllers;

use App\Auth\Guard;
use App\Core\Database;
use App\Core\HttpException;
use App\Core\ListQuery;
use App\Core\Request;
use App\Core\Response;
use App\Support\BusinessDate;

class SpecialCustomerController
{
    /** GET /api/special-customers */
    public function index(Request $req): void
    {
        Guard::authorize($req, 'customers.view');
        $db = Database::instance();
        $q = ListQuery::search($req);

        $where = ['c.deleted_at IS NULL', 'c.parent_customer_id IS NULL'];
        $params = [];
        if ($q !== '') {
            $where[] = '(c.name LIKE :q OR c.customer_code LIKE :q OR c.mobile LIKE :q)';
            $params['q'] = "%$q%";
        }
        $whereSql = implode(' AND ', $where);

        $rows = $db->fetchAll(
            "SELECT c.id, c.customer_code, c.name, c.mobile, c.aadhar_number, c.address_line1, c.location,
                    (SELECT COUNT(*) FROM customers ch WHERE ch.parent_customer_id = c.id AND ch.deleted_at IS NULL) AS linked_count
             FROM customers c
             WHERE $whereSql
             ORDER BY linked_count DESC, c.id DESC",
            $params
        );

        $totalLinked = (int)$db->scalar(
            'SELECT COUNT(*) FROM customers WHERE parent_customer_id IS NOT NULL AND deleted_at IS NULL'
        );

        Response::ok([
            'customers' => $rows,
            'total_customers' => count($rows),
            'total_linked' => $totalLinked,
        ]);
    }

    /** GET /api/special-customers/{id}/linked */
    public function linked(Request $req, array $args): void
    {
        Guard::authorize($req, 'customers.view');
        $db = Database::instance();
        $parentId = (int)$args['id'];

        $rows = $db->fetchAll(
            "SELECT c.id, c.customer_code, c.name, c.mobile, c.aadhar_number, c.address_line1, c.location,
                    (SELECT COUNT(*) FROM loans_or_chits l WHERE l.customer_id = c.id AND l.deleted_at IS NULL AND l.status = 'active') AS active_loans,
                    (SELECT COALESCE(SUM(l.principal_amount), 0) FROM loans_or_chits l WHERE l.customer_id = c.id AND l.deleted_at IS NULL AND l.status = 'active') AS loans_amount
             FROM customers c
             WHERE c.parent_customer_id = :pid AND c.deleted_at IS NULL
             ORDER BY c.id ASC",
            ['pid' => $parentId]
        );

        Response::ok($rows);
    }

    /** POST /api/special-customers/{id}/link */
    public function link(Request $req, array $args): void
    {
        Guard::authorize($req, 'customers.edit');
        $db = Database::instance();
        $parentId = (int)$args['id'];
        $childId = (int)($req->body['customer_id'] ?? 0);

        if ($childId <= 0 || $childId === $parentId) {
            throw HttpException::validation(['customer_id' => ['Select a valid customer to link.']]);
        }
        $db->update('customers', [
            'parent_customer_id' => $parentId,
            'updated_at' => BusinessDate::utcNow(),
        ], 'id = :id AND deleted_at IS NULL', ['id' => $childId]);

        Response::ok(null, 'Customer linked');
    }

    /** DELETE /api/special-customers/{id}/link/{childId} */
    public function unlink(Request $req, array $args): void
    {
        Guard::authorize($req, 'customers.edit');
        $db = Database::instance();
        $parentId = (int)$args['id'];
        $childId = (int)$args['childId'];

        $db->update('customers', [
            'parent_customer_id' => null,
            'updated_at' => BusinessDate::utcNow(),
        ], 'id = :id AND parent_customer_id = :pid', ['id' => $childId, 'pid' => $parentId]);

        Response::ok(null, 'Customer unlinked');
    }
}
