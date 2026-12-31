<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Customers\CustomerImportChecker;
use App\Services\Documents\CustomerListReader;
use App\Services\Documents\IdDocumentReader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customers → Import from Image, step 1: read customers (name, NIC, phone) from photos of a list or of ID cards.
 *
 * Read on this server only (Tesseract), like the ID document reader (owner decision 2026-12-29, project rule 9).
 * The images are not stored and nothing is sent to an outside service. Nothing is saved here:
 * staff check the rows, then CustomerController::importFromImage saves them.
 */
class CustomerImageImportController extends Controller
{
    private const MAX_FILES = 10;

    public function read(Request $request, IdDocumentReader $reader): JsonResponse
    {
        $request->validate([
            'files' => ['required', 'array', 'min:1', 'max:' . self::MAX_FILES],
            'files.*' => ['required', 'file', 'max:10240'],
        ]);

        if (!$reader->isAvailable()) {
            return response()->json([
                'message' => 'The image reader (Tesseract OCR) is not installed on this server.',
            ], 503);
        }

        $images = [];
        $rows = [];
        foreach ($request->file('files') as $imageIndex => $file) {
            $fileName = mb_substr((string) $file->getClientOriginalName(), 0, 120);
            $extension = strtolower((string) $file->getClientOriginalExtension());
            if (!in_array($extension, ['jpg', 'jpeg', 'png', 'bmp', 'tif', 'tiff', 'webp'], true)) {
                $images[] = ['index' => $imageIndex, 'file_name' => $fileName, 'rows_found' => 0, 'error' => 'Only photos or scans (JPG, PNG, BMP, TIFF, WEBP) can be read.', 'raw_text' => ''];
                continue;
            }

            try {
                // Layout 6 keeps each table row on one line; if it finds nothing, try the automatic layout (ID cards).
                $text = $reader->readText((string) $file->getRealPath(), 6);
                $found = CustomerListReader::rows($text);
                if ($found === []) {
                    $text = $reader->readText((string) $file->getRealPath());
                    $found = CustomerListReader::rows($text);
                }
            } catch (\RuntimeException $e) {
                $images[] = ['index' => $imageIndex, 'file_name' => $fileName, 'rows_found' => 0, 'error' => $e->getMessage(), 'raw_text' => ''];
                continue;
            }

            foreach ($found as $row) {
                $rows[] = $row + ['image_index' => $imageIndex];
            }
            $images[] = [
                'index' => $imageIndex,
                'file_name' => $fileName,
                'rows_found' => count($found),
                'error' => $found === [] ? 'No customer details found in this image.' : null,
                'raw_text' => mb_substr(trim($text), 0, 4000),
            ];
        }

        $seen = [];
        foreach ($rows as $row) {
            $key = CustomerImportChecker::nicKey((string) ($row['nic'] ?? ''));
            if ($key !== '') {
                $seen[$key] = ($seen[$key] ?? 0) + 1;
            }
        }

        $result = [];
        foreach ($rows as $row) {
            $clean = CustomerImportChecker::clean($row);
            $issues = $clean['issues'];
            $existingCode = null;
            if ($clean['nic'] !== '' && !in_array('NIC not valid', $issues, true)) {
                $existingCode = CustomerImportChecker::existingCustomerCode($clean['nic']);
                if ($existingCode !== null) {
                    $issues[] = 'Already registered';
                }
                if (($seen[CustomerImportChecker::nicKey($clean['nic'])] ?? 0) > 1) {
                    $issues[] = 'Same NIC twice in this upload';
                }
            }

            $result[] = [
                'image_index' => $row['image_index'],
                'name' => $row['name'],
                'nic' => $row['nic'],
                'phone' => $row['phone'],
                'other_phones' => $row['other_phones'],
                'address' => $row['address'],
                'birth_date' => $clean['birth_date'],
                'gender' => $clean['gender'],
                'existing_customer_code' => $existingCode,
                'issues' => $issues,
                'ready' => $issues === [],
                'line' => $row['line'],
            ];
        }

        return response()->json([
            'images' => $images,
            'rows' => $result,
            'read_by' => 'server',
        ]);
    }
}
