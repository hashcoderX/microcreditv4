<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Documents\IdDocumentReader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Request Loan → Documents: read name / address / NIC from a picked ID document.
 * Read on this server only (Tesseract). The file is not stored; nothing is sent to an outside service.
 */
class IdDocumentReadController extends Controller
{
    public function read(Request $request, IdDocumentReader $reader): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:10240'],
            'document_type' => ['nullable', 'string', 'max:60'],
        ]);

        $file = $request->file('file');
        $extension = strtolower((string) $file->getClientOriginalExtension());
        if ($extension === 'pdf') {
            return response()->json([
                'message' => 'PDF files cannot be read yet. Upload a photo or scan (JPG or PNG) of the document to read it.',
            ], 422);
        }
        if (!in_array($extension, ['jpg', 'jpeg', 'png', 'bmp', 'tif', 'tiff', 'webp'], true)) {
            return response()->json([
                'message' => 'Only photos or scans (JPG, PNG, BMP, TIFF, WEBP) can be read.',
            ], 422);
        }

        if (!$reader->isAvailable()) {
            return response()->json([
                'message' => 'The document reader (Tesseract OCR) is not installed on this server.',
            ], 503);
        }

        try {
            $text = $reader->readText((string) $file->getRealPath());
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $data = IdDocumentReader::parse($text);

        return response()->json([
            'document_type' => (string) $request->input('document_type', ''),
            'nic' => $data['nic'],
            'birth_date' => $data['birth_date'],
            'gender' => $data['gender'],
            'other_nics' => $data['other_nics'],
            'name' => $data['name'],
            'address' => $data['address'],
            'passport_no' => $data['passport_no'],
            'warnings' => $data['warnings'],
            'raw_text' => mb_substr(trim($text), 0, 3000),
            'read_by' => 'server',
        ]);
    }
}
