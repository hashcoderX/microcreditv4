<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // Claude AI (Anthropic). The key lives only in .env – never in code or git.
    'anthropic' => [
        'key' => env('ANTHROPIC_API_KEY'),
        'model' => env('ANTHROPIC_MODEL', 'claude-haiku-5-5'),
        'timeout' => (float) env('ANTHROPIC_TIMEOUT', 120),
    ],

    // ID document reader (Request Loan → Documents). Runs on this server; empty = Windows default path or `tesseract` in PATH.
    'tesseract' => [
        'path' => env('TESSERACT_PATH'),
    ],

    // Agreement PDF: LibreOffice (path to soffice.exe) if set, else Microsoft Word on Windows.
    'documents' => [
        'libreoffice_path' => env('DOCUMENT_PDF_LIBREOFFICE_PATH'),
        'use_ms_word' => (bool) env('DOCUMENT_PDF_USE_MS_WORD', true),
    ],

];
