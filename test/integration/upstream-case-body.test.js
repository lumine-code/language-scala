const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const CASES = require("../../spec/fixtures/upstream-case-bodies.json");

describe("Scala upstream case-body regions", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-scala");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.scala"));
  });

  afterEach(() => editor?.destroy());

  const rootNode = () => editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
  const shape = (node) =>
    "(" + node.type + node.namedChildren.map((child) => " " + shape(child)).join("") + ")";

  for (const test of CASES) {
    it(test.name + " through incremental edits and undo", async () => {
      editor.setText(test.text);
      assert.equal(await editor.whenGrammarSettled(), true);
      assert.equal(rootNode().hasError, false);
      assert.equal(shape(rootNode()), test.tree);
      editor.getBuffer().clearUndoStack();
      editor.getBuffer().append("val upstreamTail = 99\n");
      assert.equal(await editor.whenGrammarSettled(), true);
      assert.equal(rootNode().hasError, false);
      assert.equal(
        rootNode().descendantsOfType("val_definition").at(-1)?.text,
        "val upstreamTail = 99",
      );
      editor.undo();
      assert.equal(await editor.whenGrammarSettled(), true);
      assert.equal(editor.getText(), test.text);
      assert.equal(shape(rootNode()), test.tree);
    });
  }
});
