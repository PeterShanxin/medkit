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
  'alt',
  'aria-label',
  'description',
  'detail',
  'dialogTitle',
  'hint',
  'label',
  'message',
  'placeholder',
  'submitLabel',
  'text',
  'title',
]);
const brand = /^\s*medkit\s*$/i;
const sql =
  /^\s*(?:SELECT\s.+\sFROM|INSERT\s(?:OR\s\w+\s)?INTO|DELETE\sFROM|PRAGMA)\s/s;
const letters = /\p{L}/u;
const prose =
  /\p{Script=Han}|\p{L}[\p{L}’',.;:]*\s+\p{L}{2,}|^\s*\p{Lu}\p{Ll}{2,}\s*[.…!?]?\s*$/u;

/** The text of a literal. A piece of an HTML page counts without its markup. */
function textOf(literal: string): { text: string; html: boolean } {
  const html = /<\/?[a-z!][^<]*>|^"[^<>]*>/i.test(literal);
  return {
    html,
    text: html
      ? literal
          .replace(/<style>.*<\/style>/s, '')
          .replace(/^[^<>]*>/, '')
          .replace(/<[^>]*(?:>|$)/g, ' ')
      : literal,
  };
}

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

const joins = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

/** The value that a literal ends up in, such as the prop around `ready ? "Go" : "Wait"`. */
function destination(node: ts.Node): ts.Node {
  let child = node;
  let { parent } = node;
  while (
    ts.isJsxExpression(parent) ||
    ts.isParenthesizedExpression(parent) ||
    ts.isTemplateExpression(parent) ||
    ts.isTemplateSpan(parent) ||
    (ts.isConditionalExpression(parent) && parent.condition !== child) ||
    (ts.isBinaryExpression(parent) && joins.has(parent.operatorToken.kind))
  ) {
    child = parent;
    parent = parent.parent;
  }
  return parent;
}

/** Short text such as "OK" counts where a person certainly sees it. */
function isShown(node: ts.Node): boolean {
  const parent = destination(node);
  if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) return true;
  if (ts.isNewExpression(parent))
    return parent.expression.getText().endsWith('Error');
  return (
    (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent)) &&
    (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name)) &&
    visibleProps.has(parent.name.text)
  );
}

function hasFunction(node: ts.Node): boolean {
  return (
    ts.isFunctionLike(node) ||
    !!ts.forEachChild(node, (child) => hasFunction(child))
  );
}

/**
 * Finds text for people that is written in the code instead of the catalogs.
 * A comment `i18n-exempt: reason` on the line above allows one statement without a function in it.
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
    !hasFunction(node) &&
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
      const { text, html } = textOf(node.text);
      if (
        !isCode(node) &&
        !brand.test(text) &&
        !sql.test(text) &&
        !isMessageKey(text) &&
        (html || isShown(node) ? letters : prose).test(text)
      )
        report(node, text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}
