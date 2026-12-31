<?php

namespace App\Services\Documents;

use DOMDocument;
use DOMElement;
use DOMXPath;
use RuntimeException;
use ZipArchive;

/**
 * Reads and fills a Word (.docx) template that has labels with empty spaces next
 * to them (for example a table row "Name | (empty)" or a text box line "ENGINE NO:").
 *
 * Every fill-in spot has a fixed Word position:
 *   - table_cell: table_no / row_no / column_no (the empty cell to write into)
 *   - line:       paragraph_no (the paragraph that holds the label)
 * All numbers start at 0 and count in document order.
 *
 * - slots(): finds every fill-in spot with its label and position (used once, on upload).
 * - fillAt(): writes values at saved positions (used on every download, no AI).
 *
 * Everything happens on our own server. The layout, logo, fonts and the
 * Sinhala text of the template are kept exactly as they are.
 */
class DocxTemplateFiller
{
    private const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

    private const MAX_LABEL_LENGTH = 40;

    /**
     * @return list<array{kind: string, label: string, table_no: ?int, row_no: ?int, column_no: ?int, paragraph_no: ?int}>
     */
    public function slots(string $docxPath): array
    {
        $dom = $this->loadDocument($docxPath);

        return array_map(static function (array $slot): array {
            unset($slot['target'], $slot['style_from']);

            return $slot;
        }, $this->findSlots($dom));
    }

    /**
     * Plain text of the template (labels and fixed wording only – no customer data).
     */
    public function templateText(string $docxPath): string
    {
        $dom = $this->loadDocument($docxPath);
        $xpath = $this->xpath($dom);
        $lines = [];
        foreach ($xpath->query('//w:p[not(.//w:p)]') as $paragraph) {
            $text = trim($this->textOf($xpath, $paragraph));
            if ($text !== '' && ($lines === [] || end($lines) !== $text)) {
                $lines[] = $text;
            }
        }

        return implode("\n", $lines);
    }

    /**
     * Writes values at saved positions and saves a new .docx.
     *
     * @param  list<array{kind: string, label: string, table_no: ?int, row_no: ?int, column_no: ?int, paragraph_no: ?int, value: string}>  $fills
     * @return int number of spots filled
     *
     * @throws RuntimeException when a saved position no longer holds the same label (template file changed).
     */
    public function fillAt(string $docxPath, array $fills, string $outputPath): int
    {
        $dom = $this->loadDocument($docxPath);
        $filled = $this->fillDom($dom, $fills);
        $this->saveDocument($docxPath, $dom, $outputPath);

        return $filled;
    }

    /**
     * Fills the same template once per fill list and joins the copies into one .docx,
     * each copy starting on a new page (for example one arrears letter per customer).
     * All copies come from the same template, so images, styles, headers and footers are shared.
     *
     * @param  list<list<array{kind: string, label: string, table_no: ?int, row_no: ?int, column_no: ?int, paragraph_no: ?int, value: string}>>  $fillLists
     * @return int number of spots filled (all copies)
     */
    public function fillManyAt(string $docxPath, array $fillLists, string $outputPath): int
    {
        if ($fillLists === []) {
            throw new RuntimeException('Nothing to print.');
        }

        $main = null;
        $mainBody = null;
        $mainSection = null;
        $filled = 0;
        $drawingId = 100000;
        foreach (array_values($fillLists) as $index => $fills) {
            $dom = $this->loadDocument($docxPath);
            $filled += $this->fillDom($dom, $fills);
            $xpath = $this->xpath($dom);
            $xpath->registerNamespace('wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing');

            if ($index === 0) {
                $main = $dom;
                $mainBody = $xpath->query('/w:document/w:body')->item(0);
                if (!$mainBody instanceof DOMElement) {
                    throw new RuntimeException('The template has no document body.');
                }
                $last = $mainBody->lastChild;
                while ($last !== null && !$last instanceof DOMElement) {
                    $last = $last->previousSibling;
                }
                $mainSection = ($last instanceof DOMElement && $last->localName === 'sectPr') ? $last : null;
                continue;
            }

            // Drawing ids must be unique in one file, or Word asks to repair it.
            foreach ($xpath->query('//wp:docPr') as $drawing) {
                if ($drawing instanceof DOMElement) {
                    $drawing->setAttribute('id', (string) $drawingId++);
                }
            }

            $pageBreak = $main->createElementNS(self::W_NS, 'w:p');
            $run = $main->createElementNS(self::W_NS, 'w:r');
            $break = $main->createElementNS(self::W_NS, 'w:br');
            $break->setAttributeNS(self::W_NS, 'w:type', 'page');
            $run->appendChild($break);
            $pageBreak->appendChild($run);
            $mainBody->insertBefore($pageBreak, $mainSection);

            $body = $xpath->query('/w:document/w:body')->item(0);
            foreach (iterator_to_array($body?->childNodes ?? []) as $child) {
                if ($child instanceof DOMElement && $child->localName === 'sectPr') {
                    continue;
                }
                $mainBody->insertBefore($main->importNode($child, true), $mainSection);
            }
        }

        $this->saveDocument($docxPath, $main, $outputPath);

        return $filled;
    }

    /**
     * @param  list<array{kind: string, label: string, table_no: ?int, row_no: ?int, column_no: ?int, paragraph_no: ?int, value: string}>  $fills
     */
    private function fillDom(DOMDocument $dom, array $fills): int
    {
        $xpath = $this->xpath($dom);

        // Find every slot first, then write. Writing changes the text of a cell / paragraph.
        $slotsByPosition = [];
        foreach ($this->findSlots($dom) as $slot) {
            $slotsByPosition[self::positionKey($slot)] = $slot;
        }

        $filled = 0;
        foreach ($fills as $fill) {
            $value = trim((string) ($fill['value'] ?? ''));
            if ($value === '') {
                continue;
            }

            $slot = $slotsByPosition[self::positionKey($fill)] ?? null;
            if ($slot === null || self::normalizeLabel($slot['label']) !== self::normalizeLabel((string) $fill['label'])) {
                throw new RuntimeException(
                    'The agreement template does not match its saved fields (label "' . $fill['label'] . '"). '
                    . 'Open Company Settings → Document templates → Fields and click "Analyse again".'
                );
            }

            if ($slot['kind'] === 'table_cell') {
                $paragraph = $xpath->query('.//w:p', $slot['target'])->item(0);
                if (!$paragraph instanceof DOMElement) {
                    $paragraph = $dom->createElementNS(self::W_NS, 'w:p');
                    $slot['target']->appendChild($paragraph);
                }
                $paragraph->appendChild($this->makeRun($dom, $xpath, $slot['style_from'], $value));
            } else {
                $paragraph = $slot['target'];
                $rawText = $this->textOf($xpath, $paragraph);
                $separator = str_ends_with(rtrim($rawText), ':') ? ' ' : ': ';
                if ($separator === ' ' && preg_match('/\s$/u', $rawText)) {
                    $separator = '';
                }
                $paragraph->appendChild($this->makeRun($dom, $xpath, $paragraph, $separator . $value));
            }
            $filled++;
        }

        return $filled;
    }

    private function saveDocument(string $templatePath, DOMDocument $dom, string $outputPath): void
    {
        if (!@copy($templatePath, $outputPath)) {
            throw new RuntimeException('Could not create the document file.');
        }
        $zip = new ZipArchive();
        if ($zip->open($outputPath) !== true) {
            throw new RuntimeException('Could not open the new document file.');
        }
        $zip->addFromString('word/document.xml', $dom->saveXML());
        $zip->close();
    }

    /** "CHASSISS NO: " → "chassiss no" (used to match the same label everywhere). */
    public static function normalizeLabel(string $label): string
    {
        $label = mb_strtolower(trim($label));
        $label = preg_replace('/[\s\x{00A0}]+/u', ' ', $label) ?? $label;

        return trim(rtrim(trim($label), ':.-'));
    }

    /** @param  array<string, mixed>  $slot */
    private static function positionKey(array $slot): string
    {
        return ($slot['kind'] ?? '') === 'table_cell'
            ? 't:' . (int) $slot['table_no'] . ':' . (int) $slot['row_no'] . ':' . (int) $slot['column_no']
            : 'p:' . (int) $slot['paragraph_no'];
    }

    /**
     * @return list<array{kind: string, label: string, table_no: ?int, row_no: ?int, column_no: ?int, paragraph_no: ?int, target: DOMElement, style_from: DOMElement}>
     */
    private function findSlots(DOMDocument $dom): array
    {
        $xpath = $this->xpath($dom);
        $slots = [];

        // 1. Table rows: "Label | (empty cell)". Position = table / row / column of the empty cell.
        foreach ($xpath->query('//w:tbl') as $tableNo => $table) {
            $rowNo = 0;
            foreach ($table->childNodes as $row) {
                if (!$row instanceof DOMElement || $row->localName !== 'tr') {
                    continue;
                }
                $cells = [];
                foreach ($row->childNodes as $child) {
                    if ($child instanceof DOMElement && $child->localName === 'tc') {
                        $cells[] = $child;
                    }
                }
                for ($i = 0; $i < count($cells) - 1; $i++) {
                    $label = trim($this->textOf($xpath, $cells[$i]));
                    $next = trim($this->textOf($xpath, $cells[$i + 1]));
                    if ($label !== '' && $next === '' && mb_strlen($label) <= self::MAX_LABEL_LENGTH) {
                        $slots[] = [
                            'kind' => 'table_cell',
                            'label' => $label,
                            'table_no' => $tableNo,
                            'row_no' => $rowNo,
                            'column_no' => $i + 1,
                            'paragraph_no' => null,
                            'target' => $cells[$i + 1],
                            'style_from' => $cells[$i],
                        ];
                    }
                }
                $rowNo++;
            }
        }

        // 2. Short lines outside tables (text boxes, "ENGINE NO:", "Date:"). Position = paragraph number.
        foreach ($xpath->query('//w:p') as $paragraphNo => $paragraph) {
            if ($xpath->query('.//w:p|ancestor::w:tbl|.//w:drawing|.//w:pict', $paragraph)->length > 0) {
                continue;
            }
            $label = trim($this->textOf($xpath, $paragraph));
            if ($label === '' || mb_strlen($label) > self::MAX_LABEL_LENGTH || !preg_match('/\p{L}/u', $label)) {
                continue;
            }
            $slots[] = [
                'kind' => 'line',
                'label' => $label,
                'table_no' => null,
                'row_no' => null,
                'column_no' => null,
                'paragraph_no' => $paragraphNo,
                'target' => $paragraph,
                'style_from' => $paragraph,
            ];
        }

        return $slots;
    }

    /** New text run that copies the font of the last text run in $styleFrom. */
    private function makeRun(DOMDocument $dom, DOMXPath $xpath, DOMElement $styleFrom, string $text): DOMElement
    {
        $run = $dom->createElementNS(self::W_NS, 'w:r');
        $runs = $xpath->query('.//w:r[w:t]', $styleFrom);
        if ($runs->length > 0) {
            $style = $xpath->query('w:rPr', $runs->item($runs->length - 1))->item(0);
            if ($style instanceof DOMElement) {
                $run->appendChild($style->cloneNode(true));
            }
        }
        $textNode = $dom->createElementNS(self::W_NS, 'w:t');
        $textNode->setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        $textNode->appendChild($dom->createTextNode($text));
        $run->appendChild($textNode);

        return $run;
    }

    private function textOf(DOMXPath $xpath, DOMElement $node): string
    {
        $text = '';
        foreach ($xpath->query('.//w:t', $node) as $t) {
            $text .= $t->textContent;
        }

        return $text;
    }

    private function loadDocument(string $docxPath): DOMDocument
    {
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('The PHP "zip" extension is off. Turn on extension=zip in php.ini and restart the backend.');
        }
        $zip = new ZipArchive();
        if ($zip->open($docxPath) !== true) {
            throw new RuntimeException('The template is not a valid .docx file. Please upload it again as .docx (not .doc).');
        }
        $xml = $zip->getFromName('word/document.xml');
        $zip->close();
        if (!is_string($xml) || $xml === '') {
            throw new RuntimeException('The template has no document content.');
        }

        $dom = new DOMDocument();
        $dom->preserveWhiteSpace = true;
        if (!$dom->loadXML($xml, LIBXML_NONET | LIBXML_PARSEHUGE)) {
            throw new RuntimeException('The template content could not be read.');
        }

        return $dom;
    }

    private function xpath(DOMDocument $dom): DOMXPath
    {
        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('w', self::W_NS);

        return $xpath;
    }
}
