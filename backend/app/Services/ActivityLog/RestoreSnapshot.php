<?php

namespace App\Services\ActivityLog;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Everything a delete is about to remove, saved so the delete can be undone ("restored as before").
 *
 * - rows:  full copy of every row that the delete removes: the record itself, rows removed by
 *          database cascades (found from the real foreign keys), and rows the controller removes
 *          itself (added by DeleteActivityMap). Soft-deleted rows are copied too.
 * - watch: rows that the delete CHANGES but does not remove (a link set to NULL, staff moved to
 *          another designation, a loan balance reduced). "before" is read now, "after" right after
 *          the delete. Restore only puts "before" back if the row still has the "after" value
 *          (exact), or adds the difference back (delta, for money balances).
 * - files: uploaded files (columns ending in "path") copied to storage/app/activity-restore/<uuid>/files.
 *
 * Saved as storage/app/activity-restore/<uuid>/restore.json (not in the database, so a large
 * snapshot never hits the MySQL packet limit).
 */
class RestoreSnapshot
{
    private const MAX_ROWS = 20000;
    private const MAX_FILES = 300;
    private const MAX_FILE_BYTES = 209715200; // 200 MB

    /** @var array<string, array<string, array>> table => id => row */
    public array $rows = [];

    /** @var array<string, array{table: string, id: string, mode: string, before: array, after: ?array, gone: bool}> */
    public array $watch = [];

    /** @var string[] public-disk paths that were copied */
    public array $files = [];

    public ?string $notRestorable = null;

    public ?array $root = null;

    public ?string $hook = null;

    public array $hookArgs = [];

    private int $count = 0;

    private int $fileBytes = 0;

    private static ?array $foreignKeys = null;

    public function __construct(public readonly string $uuid)
    {
    }

    public static function directory(string $uuid): string
    {
        return storage_path('app/activity-restore/' . $uuid);
    }

    public function setRoot(string $table, string|int $id): void
    {
        $this->root = ['table' => $table, 'id' => (string) $id];
    }

    public function markNotRestorable(string $reason): void
    {
        $this->notRestorable ??= $reason;
    }

    /**
     * Copy rows by id, then follow every ON DELETE CASCADE / SET NULL foreign key that points at them.
     *
     * @param string[] $skipTables child tables not to follow (the restore hook rebuilds them)
     */
    public function addRows(string $table, array $ids, array $skipTables = []): void
    {
        if ($this->notRestorable !== null) {
            return;
        }

        $ids = array_values(array_unique(array_filter(array_map(static fn ($v) => (string) $v, $ids), static fn ($v) => $v !== '')));
        $newIds = array_values(array_filter($ids, fn ($id) => !isset($this->rows[$table][$id])));
        if ($newIds === []) {
            return;
        }

        if (!Schema::hasColumn($table, 'id')) {
            $this->markNotRestorable("Table {$table} has no id column.");

            return;
        }

        foreach (array_chunk($newIds, 500) as $chunk) {
            foreach (DB::table($table)->whereIn('id', $chunk)->get() as $row) {
                $this->rows[$table][(string) $row->id] = (array) $row;
                $this->count++;
            }
        }

        if ($this->count > self::MAX_ROWS) {
            $this->markNotRestorable('Too many linked rows to keep a copy (more than ' . self::MAX_ROWS . ').');

            return;
        }

        foreach (self::foreignKeysTo($table) as [$childTable, $column, $rule]) {
            if (in_array($childTable, $skipTables, true)) {
                continue;
            }

            if ($rule === 'CASCADE') {
                $childIds = [];
                foreach (array_chunk($newIds, 500) as $chunk) {
                    $childIds = array_merge($childIds, DB::table($childTable)->whereIn($column, $chunk)->pluck('id')->all());
                }
                if ($childIds !== []) {
                    $this->addRows($childTable, $childIds, $skipTables);
                }
            } elseif ($rule === 'SET NULL') {
                foreach (array_chunk($newIds, 500) as $chunk) {
                    foreach (DB::table($childTable)->whereIn($column, $chunk)->get(['id', $column]) as $ref) {
                        $this->watchRow($childTable, $ref->id, [$column => $ref->{$column}], 'exact');
                    }
                }
            }
        }
    }

    /** Rows the controller removes itself (not through a foreign key). */
    public function addRowsWhere(string $table, string $column, mixed $value, array $skipTables = []): void
    {
        if ($value === null || $value === '' || !Schema::hasTable($table)) {
            return;
        }

        $this->addRows($table, DB::table($table)->where($column, $value)->pluck('id')->all(), $skipTables);
    }

    /** Rows whose $columns the delete changes (e.g. moved to another designation). */
    public function watchWhere(string $table, string $column, mixed $value, array $columns, string $mode = 'exact'): void
    {
        if ($value === null || $value === '' || !Schema::hasTable($table)) {
            return;
        }

        foreach (DB::table($table)->where($column, $value)->get(array_merge(['id'], $columns)) as $row) {
            $this->watchRow($table, $row->id, array_intersect_key((array) $row, array_flip($columns)), $mode);
        }
    }

    public function watchRow(string $table, string|int $id, array $before, string $mode = 'exact'): void
    {
        if ($this->notRestorable !== null) {
            return;
        }

        $key = $table . '#' . $id;
        if (isset($this->watch[$key])) {
            $this->watch[$key]['before'] += $before;

            return;
        }

        $this->watch[$key] = ['table' => $table, 'id' => (string) $id, 'mode' => $mode, 'before' => $before, 'after' => null, 'gone' => false];
        if (++$this->count > self::MAX_ROWS) {
            $this->markNotRestorable('Too many linked rows to keep a copy (more than ' . self::MAX_ROWS . ').');
        }
    }

    /** Watch a row and read the given columns now. */
    public function watchColumns(string $table, string|int $id, array $columns, string $mode = 'exact'): void
    {
        $row = DB::table($table)->where('id', $id)->first($columns);
        if ($row) {
            $this->watchRow($table, $id, (array) $row, $mode);
        }
    }

    /**
     * Watch every column of the matching rows (except id / timestamps), e.g. a loan and its other
     * payments that the delete recalculates. Restore puts the old values back when nobody changed them since.
     */
    public function watchAllColumns(string $table, string $column, mixed $value, string $mode = 'exact', array $exclude = []): void
    {
        if ($value === null || $value === '' || !Schema::hasTable($table)) {
            return;
        }

        $skip = array_flip(array_merge(['id', 'created_at', 'updated_at'], $exclude));
        foreach (DB::table($table)->where($column, $value)->get() as $row) {
            $values = array_diff_key((array) $row, $skip);
            $this->watchRow($table, $row->id, $values, $mode);
        }
    }

    public function useHook(string $hook, array $args = []): void
    {
        $this->hook = $hook;
        $this->hookArgs = $args;
    }

    /** Copy uploaded files referenced by the saved rows (before the delete removes them). */
    public function copyFiles(): void
    {
        if ($this->notRestorable !== null) {
            return;
        }

        try {
            $disk = Storage::disk('public');
            foreach ($this->rows as $rows) {
                foreach ($rows as $row) {
                    foreach ($row as $column => $value) {
                        if (!is_string($value) || $value === '' || !preg_match('/(^|_)path$/', (string) $column)) {
                            continue;
                        }
                        $path = ltrim(preg_replace('#^/?storage/#', '', $value), '/');
                        if ($path === '' || str_contains($path, '..') || preg_match('#^[a-z]+://#i', $path) || in_array($path, $this->files, true)) {
                            continue;
                        }
                        if (count($this->files) >= self::MAX_FILES || !$disk->exists($path)) {
                            continue;
                        }
                        $size = (int) $disk->size($path);
                        if ($this->fileBytes + $size > self::MAX_FILE_BYTES) {
                            continue;
                        }
                        $target = self::directory($this->uuid) . '/files/' . $path;
                        File::ensureDirectoryExists(dirname($target));
                        File::copy($disk->path($path), $target);
                        $this->files[] = $path;
                        $this->fileBytes += $size;
                    }
                }
            }
        } catch (Throwable $e) {
            // Rows can still be restored without the file copies.
            report($e);
        }
    }

    /** After the delete: read the "after" values of watched rows and check the record is really gone. */
    public function finalize(): void
    {
        foreach ($this->watch as $key => $item) {
            $current = DB::table($item['table'])->where('id', $item['id'])->first(array_keys($item['before']));
            if (!$current) {
                $this->watch[$key]['gone'] = true;
                continue;
            }
            $this->watch[$key]['after'] = (array) $current;
        }

        if ($this->root !== null) {
            $saved = $this->rows[$this->root['table']][$this->root['id']] ?? null;
            $current = DB::table($this->root['table'])->where('id', $this->root['id'])->first();
            if ($saved === null) {
                $this->markNotRestorable('The record was not found before the delete.');
            } elseif ($current && (!property_exists($current, 'deleted_at') || $current->deleted_at === null)) {
                $this->markNotRestorable('The record was not removed by this action.');
            }
        }
    }

    public function rowCount(): int
    {
        return array_sum(array_map('count', $this->rows));
    }

    /** Write restore.json. Returns the path relative to storage/app. */
    public function save(string $definitionKey): string
    {
        $directory = self::directory($this->uuid);
        File::ensureDirectoryExists($directory);

        $payload = [
            'version' => 1,
            'uuid' => $this->uuid,
            'definition' => $definitionKey,
            'root' => $this->root,
            'hook' => $this->hook,
            'hook_args' => $this->hookArgs,
            'rows' => $this->rows,
            'watch' => array_values($this->watch),
            'files' => $this->files,
        ];

        File::put($directory . '/restore.json', json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR));

        return 'activity-restore/' . $this->uuid . '/restore.json';
    }

    /** The delete failed: remove copied files. */
    public function discard(): void
    {
        try {
            File::deleteDirectory(self::directory($this->uuid));
        } catch (Throwable) {
            // nothing to do
        }
    }

    /**
     * Foreign keys that point at $table: [child table, child column, delete rule].
     *
     * @return array<int, array{0: string, 1: string, 2: string}>
     */
    public static function foreignKeysTo(string $table): array
    {
        return self::foreignKeys()[$table] ?? [];
    }

    /** @return array<string, array<int, array{0: string, 1: string, 2: string}>> parent => list */
    public static function foreignKeys(): array
    {
        if (self::$foreignKeys !== null) {
            return self::$foreignKeys;
        }

        $rows = DB::select(
            'select kcu.referenced_table_name as parent, kcu.table_name as child, kcu.column_name as col, rc.delete_rule as rule_name
             from information_schema.key_column_usage kcu
             join information_schema.referential_constraints rc
               on rc.constraint_name = kcu.constraint_name and rc.constraint_schema = kcu.constraint_schema
             where kcu.table_schema = database() and kcu.referenced_table_name is not null'
        );

        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row->parent][] = [(string) $row->child, (string) $row->col, strtoupper((string) $row->rule_name)];
        }

        return self::$foreignKeys = $map;
    }
}
