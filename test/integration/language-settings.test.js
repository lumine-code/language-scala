const { describe, before, after, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("scala editing settings", () => {
  let editor, pairingWasActive;
  before(() => {
    pairingWasActive = lumine.packages.isPackageActive("bracket-matcher");
  });
  after(async () => {
    if (!pairingWasActive) await lumine.packages.deactivatePackage("bracket-matcher");
  });
  beforeEach(async () => {
    editor = null;
    await lumine.packages.activatePackage("language-scala");
    await lumine.packages.activatePackage("bracket-matcher");
  });
  afterEach(() => editor?.destroy());
  async function start(scope, text = "value") {
    editor ??= await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName(scope));
    editor.setText(text);
    assert.equal(await editor.whenGrammarSettled(), true);
    editor.update({ autoIndent: false });
  }
  for (const [scope, line, block] of [["source.scala", "//", ["/*", "*/"]]]) {
    it("exposes line and block comment metadata in " + scope, async () => {
      await start(scope);
      assert.deepEqual(await editor.getCommentDelimitersForBufferPosition([0, 0]), { line, block });
      await editor.toggleLineCommentsForBufferRows(0, 0);
      assert.equal(editor.getText(), line + " value");
      await editor.toggleLineCommentsForBufferRows(0, 0);
      assert.equal(editor.getText(), "value");
    });
    it("round trips block comments using the advertised delimiters in " + scope, async () => {
      await start(scope);
      const { block } = await editor.getCommentDelimitersForBufferPosition([0, 0]);
      const options = {
        commentStrings: { commentStartString: block[0], commentEndString: block[1] },
      };
      await editor.toggleLineCommentsForBufferRows(0, 0, options);
      assert.equal(editor.getText(), block[0] + " value " + block[1]);
      await editor.toggleLineCommentsForBufferRows(0, 0, options);
      assert.equal(editor.getText(), "value");
    });
  }
  async function typeExpression(expression) {
    await start("source.scala", "val value = ");
    editor.setCursorBufferPosition([0, Infinity]);
    for (const character of expression) {
      await editor.insertText(character, { autoIndent: false, autoDecreaseIndent: false });
      await editor.whenGrammarSettled();
    }
    assert.equal(editor.getText(), "val value = " + expression, expression);
    const tree = editor.getBuffer().getLanguageMode().tree.rootNode;
    assert.equal(tree.hasError, false, expression);
    return tree;
  }
  it("types symbols and quoted types or expressions without a trailing apostrophe", async () => {
    for (const expression of ["'symbol", "'[T]", "'{ value }"]) {
      const tree = await typeExpression(expression);
      assert.equal(tree.descendantsOfType("quote_expression").length, 1);
    }
    assert.ok(
      lumine.config
        .get("bracket-matcher.autocompleteCharacters", {
          scope: editor.getRootScopeDescriptor(),
        })
        .includes("''"),
    );
  });
  it("types complete character literals while apostrophe automatic actions are disabled", async () => {
    for (const expression of ["'a'", "'\\n'"]) {
      const tree = await typeExpression(expression);
      assert.equal(tree.descendantsOfType("character_literal").length, 1);
    }
  });
});
