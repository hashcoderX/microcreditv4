<?php

namespace App\Services\Customers;

use App\Models\Customer;
use App\Services\Documents\CustomerListReader;
use App\Services\Documents\IdDocumentReader;

/**
 * Checks rows for "Import customers from image" (read step and save step use the same rules).
 *
 * A row can be saved only when it has a name, a valid Sri Lankan NIC (it gives date of birth and gender)
 * and a Sri Lankan phone number, and the NIC is not already registered or repeated in the same upload.
 */
class CustomerImportChecker
{
    /**
     * Cleaned values and the problems that stop the row from being saved.
     *
     * @param array{name?: ?string, nic?: ?string, phone?: ?string, address?: ?string} $row
     * @return array{name: string, nic: string, phone: ?string, address: string, birth_date: ?string, gender: ?string, issues: list<string>}
     */
    public static function clean(array $row): array
    {
        $name = trim(preg_replace('/\s+/', ' ', (string) ($row['name'] ?? '')));
        $nic = strtoupper(preg_replace('/[\s\-]/', '', (string) ($row['nic'] ?? '')));
        $phoneInput = trim((string) ($row['phone'] ?? ''));
        $phone = $phoneInput === '' ? null : CustomerListReader::normalizePhone($phoneInput);
        $address = trim(preg_replace('/\s+/', ' ', (string) ($row['address'] ?? '')));

        $issues = [];
        if (mb_strlen($name) < 3 || preg_match_all('/\p{L}/u', $name) < 3) {
            $issues[] = 'Name missing';
        }

        $details = $nic === '' ? null : IdDocumentReader::nicDetails($nic);
        if ($nic === '') {
            $issues[] = 'NIC missing';
        } elseif ($details === null || !$details['valid'] || $details['birth_date'] === null) {
            $issues[] = 'NIC not valid';
        }

        if ($phoneInput === '') {
            $issues[] = 'Phone missing';
        } elseif ($phone === null) {
            $issues[] = 'Phone not valid';
        }

        return [
            'name' => mb_substr($name, 0, 255),
            'nic' => $nic,
            'phone' => $phone,
            'address' => mb_substr($address, 0, 1000),
            'birth_date' => ($details['valid'] ?? false) ? $details['birth_date'] : null,
            'gender' => ($details['valid'] ?? false) ? $details['gender'] : null,
            'issues' => $issues,
        ];
    }

    /**
     * The same NIC written both ways: old 851234567V = new 198512340567.
     *
     * @return list<string>
     */
    public static function nicVariants(string $nic): array
    {
        $nic = strtoupper(trim($nic));
        if ($nic === '') {
            return [];
        }

        $variants = [$nic];
        if (preg_match('/^(\d{5})(\d{4})[VX]$/', $nic, $m)) {
            $variants[] = '19' . $m[1] . '0' . $m[2];
        } elseif (preg_match('/^19(\d{5})0(\d{4})$/', $nic, $m)) {
            $variants[] = $m[1] . $m[2] . 'V';
            $variants[] = $m[1] . $m[2] . 'X';
        }

        return array_values(array_unique($variants));
    }

    /** Key that is the same for both ways of writing one NIC. */
    public static function nicKey(string $nic): string
    {
        $variants = self::nicVariants($nic);
        foreach ($variants as $variant) {
            if (preg_match('/^\d{12}$/', $variant)) {
                return $variant;
            }
        }

        return $variants[0] ?? '';
    }

    /**
     * Customer code of the customer already registered with this NIC (any branch), or null.
     */
    public static function existingCustomerCode(string $nic): ?string
    {
        $variants = self::nicVariants($nic);
        if ($variants === []) {
            return null;
        }

        $code = Customer::query()
            ->where(function ($query) use ($variants) {
                $query->whereIn('nic_passport', $variants)->orWhereIn('old_nic', $variants);
            })
            ->value('customer_code');

        return $code !== null ? (string) $code : null;
    }
}
