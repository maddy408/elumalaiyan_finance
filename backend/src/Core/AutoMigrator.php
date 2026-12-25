<?php
namespace App\Core;

use PDO;
use Throwable;

/**
 * Lightweight automatic schema & migration runner for zero-touch deployments.
 *
 * - On normal requests, checks a single hash stamp file in storage/ (<0.1ms).
 * - On a fresh empty DB, automatically runs schema.sql + seed.sql (roles/users/config only).
 * - Whenever new files appear in database/migrations/, runs them once in order
 *   and records them in `_schema_migrations`.
 */
final class AutoMigrator
{
    public static function ensureUpToDate(string $backendDir): void
    {
        $dbDir = is_dir($backendDir . '/database')
            ? $backendDir . '/database'
            : dirname($backendDir) . '/database';

        if (!is_dir($dbDir)) {
            return;
        }

        $migDir = $dbDir . '/migrations';
        $files = is_dir($migDir) ? (glob($migDir . '/*.sql') ?: []) : [];
        sort($files);

        $sigParts = [];
        foreach ([$dbDir . '/schema.sql', $dbDir . '/seed.sql'] as $baseFile) {
            if (is_file($baseFile)) {
                $sigParts[] = basename($baseFile) . ':' . filesize($baseFile);
            }
        }
        foreach ($files as $f) {
            $sigParts[] = basename($f) . ':' . filesize($f);
        }
        $sig = substr(md5(implode('|', $sigParts)), 0, 16);

        $storageDir = $backendDir . '/storage';
        $stampFile = $storageDir . '/.migrated_' . $sig;
        if (is_file($stampFile)) {
            return;
        }

        $pdo = Database::instance()->pdo();

        // 1. Fresh empty database -> auto-install schema + seed (no dummy tenants)
        $tablesCount = (int)$pdo->query(
            'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()'
        )->fetchColumn();

        if ($tablesCount === 0) {
            if (is_file($dbDir . '/schema.sql')) {
                self::runSqlFile($pdo, $dbDir . '/schema.sql');
            }
            if (is_file($dbDir . '/seed.sql')) {
                self::runSqlFile($pdo, $dbDir . '/seed.sql');
            }
        }

        // 2. Ensure migrations tracking table exists and run pending migrations
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS `_schema_migrations` (
                `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                `migration` VARCHAR(255) NOT NULL,
                `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uq_migration` (`migration`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );

        $stmtCheck  = $pdo->prepare('SELECT COUNT(*) FROM `_schema_migrations` WHERE `migration` = :m');
        $stmtRecord = $pdo->prepare('INSERT IGNORE INTO `_schema_migrations` (`migration`) VALUES (:m)');

        foreach ($files as $f) {
            $name = basename($f);
            $stmtCheck->execute(['m' => $name]);
            if ((int)$stmtCheck->fetchColumn() > 0) {
                continue;
            }
            try {
                self::runSqlFile($pdo, $f);
                $stmtRecord->execute(['m' => $name]);
            } catch (Throwable $e) {
                $msg = $e->getMessage();
                if (
                    stripos($msg, 'Duplicate column') !== false
                    || stripos($msg, 'already exists') !== false
                    || stripos($msg, 'Duplicate key') !== false
                ) {
                    $stmtRecord->execute(['m' => $name]);
                } else {
                    error_log('[auto-migrate] ' . $name . ': ' . $msg);
                }
            }
        }

        // 3. Write stamp file so subsequent requests skip DB checks
        if (is_dir($storageDir) && is_writable($storageDir)) {
            foreach (glob($storageDir . '/.migrated_*') ?: [] as $old) {
                @unlink($old);
            }
            @file_put_contents($stampFile, date('c'));
        }
    }

    private static function runSqlFile(PDO $pdo, string $path): void
    {
        $sql = file_get_contents($path);
        if ($sql === false) {
            return;
        }
        $sql = preg_replace('/^\s*--.*$/m', '', $sql);
        $statements = array_filter(array_map('trim', preg_split('/;\s*[\r\n]/', $sql)));
        foreach ($statements as $stmt) {
            if ($stmt === '' || strtoupper($stmt) === 'COMMIT') {
                continue;
            }
            $pdo->exec($stmt);
        }
    }
}
