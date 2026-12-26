const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const CASES = require("../../spec/fixtures/upstream-language-fixes.json");

describe("scala upstream language fixes", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-scala");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.scala"));
  });

  afterEach(() => editor?.destroy());

  const rootNode = () => editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);

  for (const test of CASES) {
    it(test.name + " through incremental edits and undo", async () => {
      editor.setText(test.text);
      assert.equal(await editor.whenGrammarSettled(), true);
      const root = rootNode();
      assert.equal(root.hasError, false);
      for (const [type, count] of Object.entries(test.types || {})) {
        assert.equal(
          root.descendantsOfType(type).filter((node) => node.isNamed).length,
          count,
          type,
        );
      }
      if (test.field) {
        assert.equal(
          root.descendantsOfType(test.field.type)[0]?.childForFieldName(test.field.field)?.text,
          test.field.text,
        );
      }
      if (test.lastAssignment) {
        assert.equal(
          root.descendantsOfType("assignment_expression").at(-1)?.text,
          test.lastAssignment,
        );
      }
      if (test.commentText) {
        assert.equal(root.descendantsOfType("comment")[0]?.text, test.commentText);
      }
      for (const check of test.scopes || []) {
        const index = test.text.indexOf(check.needle);
        assert.ok(index >= 0, check.needle);
        const point = editor.getBuffer().positionForCharacterIndex(index + (check.offset || 0));
        const scopes = editor.scopeDescriptorForBufferPosition(point).getScopesArray();
        assert.ok(scopes.includes(check.contains), check.needle);
        if (check.excludes) assert.ok(!scopes.includes(check.excludes), check.needle);
      }

      editor.getBuffer().clearUndoStack();
      const suffix = (test.text.endsWith("\n") ? "" : "\n") + "val upstreamTail = 99\n";
      editor.getBuffer().append(suffix);
      assert.equal(await editor.whenGrammarSettled(), true);
      assert.equal(rootNode().hasError, false);
      assert.equal(rootNode().text, test.text + suffix);
      editor.undo();
      assert.equal(await editor.whenGrammarSettled(), true);
      assert.equal(editor.getText(), test.text);
      assert.equal(rootNode().hasError, false);
    });
  }
});
