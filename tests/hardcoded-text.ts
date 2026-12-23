import ts from 'typescript';
import { isMessageKey } from '../src/i18n';

export interface HardcodedText {
  file: string;
  line: number;
  text: string;
}

/** Props that a person sees or a screen reader reads. */
const visibleProps = new Set([
  'accessibilityHint',
  'accessibilityLabel',
  'description',
  'detail',
  'dialogTitle',
  'hint',
  'label',
  'placeholder',
  'submitLabel',
  'title',
]);
const brand = /^\s*medkit\s*$/i;
const sql = /^\s*(?:SELECT|INSERT|DELETE|PRAGMA)\b/;
const letters = /\p{L}/u;
const prose =
  /\p{Script=Han}|\p{L}[\p{L}’',.;:]*\s+\p{L}{2,}|^\s*\p{Lu}\p{Ll}{2,}\s*[.…!?]?\s*$/u;

function isCode(node: ts.Node): boolean {
  const { parent } = node;
  return (
    ts.isImportDeclaration(parent) ||
    (ts.isJsxAttribute(parent) && parent.name.getText() === 'rel') ||
    ts.isExportDeclaration(parent) ||
    ts.isLiteralTypeNode(parent) ||
    ts.isTemplateLiteralTypeNode(parent) ||
    (ts.isPropertyAssignment(parent) && parent.name === node)
  );
}

function isVisibleProp(node: ts.Node): boolean {
  let { parent } = node;
  while (
    ts.isJsxExpression(parent) ||
    ts.isConditionalExpression(parent) ||
    ts.isTemplateExpression(parent) ||
    ts.isTemplateSpan(parent)
  )
    parent = parent.parent;
  return (
    (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent)) &&
    (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name)) &&
    visibleProps.has(parent.name.text)
  );
}

/**
 * Finds text for people that is written in the code instead of the catalogs.
 * A comment `i18n-exempt: reason` on the line above allows one statement.
 */
export function findHardcodedText(
  file: string,
  source: string,
): HardcodedText[] {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: HardcodedText[] = [];
  const report = (node: ts.Node, text: string) =>
    found.push({
      file,
      line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      text: text.trim().replace(/\s+/g, ' '),
    });
  const exempt = (node: ts.Node) =>
    ts
      .getLeadingCommentRanges(source, node.getFullStart())
      ?.some(({ pos, end }) => /i18n-exempt: \S/.test(source.slice(pos, end)));
  const visit = (node: ts.Node) => {
    if (exempt(node)) return;
    if (ts.isJsxText(node)) {
      if (letters.test(node.text) && !brand.test(node.text))
        report(node, node.text);
    } else if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      if (
        !isCode(node) &&
        !brand.test(node.text) &&
        !sql.test(node.text) &&
        !isMessageKey(node.text) &&
        (isVisibleProp(node) ? letters.test(node.text) : prose.test(node.text))
      )
        report(node, node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}
