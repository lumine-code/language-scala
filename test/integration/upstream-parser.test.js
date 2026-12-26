const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Scala upstream grammar regressions", () => {
  let editor;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-scala");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.scala"));
  });

  afterEach(() => editor?.destroy());

  async function parse(text) {
    editor.setText(text);
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    return root;
  }

  it("keeps a continued parameter clause in the extension header", async () => {
    const root = await parse("extension (x: A)\n    (using b: B = new B {})\n  def f = x\n");
    const [extension] = root.descendantsOfType("extension_definition");
    assert.deepEqual(
      extension.namedChildren.map((node) => node.type),
      ["parameters", "parameters", "function_definition"],
    );
    assert.equal(extension.namedChildren[1].text, "(using b: B = new B {})");
  });

  it("accepts a placeholder match in a polymorphic function body", async () => {
    const root = await parse("val render = [T] => _ match { case value => value }\n");
    const [lambda] = root.descendantsOfType("lambda_expression");
    assert.equal(lambda.childForFieldName("type_parameters").text, "[T]");
    const [match] = lambda.descendantsOfType("match_expression");
    assert.equal(match.childForFieldName("value").type, "wildcard");

    const typed = await parse("val identity = [T] => (value: T) => value\n");
    const [typedLambda] = typed.descendantsOfType("lambda_expression");
    assert.equal(typedLambda.childForFieldName("parameters").text, "(value: T)");
  });

  it("separates an infix star operator from a repeated match pattern", async () => {
    const root = await parse("items match {\n  case Pair(left * right, tail*) => left\n}\n");
    const [pattern] = root.descendantsOfType("infix_pattern");
    assert.equal(pattern.childForFieldName("operator").text, "*");
    assert.deepEqual(
      root.descendantsOfType("repeat_pattern").map((node) => node.text),
      ["tail*"],
    );
  });

  it("attaches an end marker to a class with an empty colon body", async () => {
    const root = await parse("class Empty:\nend Empty\n");
    const [definition] = root.descendantsOfType("class_definition");
    assert.deepEqual(definition.childForFieldName("body").namedChildren, []);
    assert.deepEqual(
      definition.descendantsOfType("end_marker").map((node) => node.text),
      ["end Empty"],
    );
  });

  it("continues a call with a more deeply indented argument clause", async () => {
    const root = await parse("def use =\n  val result = combine(1)\n    (2)\n  result\n");
    const [definition] = root.descendantsOfType("val_definition");
    const call = definition.childForFieldName("value");
    assert.equal(call.childForFieldName("function").text, "combine(1)");
    assert.equal(call.childForFieldName("arguments").text, "(2)");
  });

  it("retains every member of an indented block across the scanner width boundary", async () => {
    for (const width of [4095, 4096, 4097]) {
      const indent = " ".repeat(width);
      const root = await parse(
        `object Example:\n${indent}val first = 1\n${indent}val second = 2\n`,
      );
      const [definition] = root.descendantsOfType("object_definition");
      const members = definition.descendantsOfType("val_definition");
      assert.deepEqual(
        members.map((member) => member.childForFieldName("pattern").text),
        ["first", "second"],
        `indent width ${width}`,
      );
    }
  });

  it("attaches end markers after semicolon-only lines to their definitions", async () => {
    const root = await parse(
      "class Group:\n  def total = {\n    1\n  }\n  ;\n  end total\n;\nend Group\n",
    );
    const markers = root.descendantsOfType("end_marker");
    assert.deepEqual(
      markers.map((node) => [node.text, node.parent.type]),
      [
        ["end total", "function_definition"],
        ["end Group", "class_definition"],
      ],
    );
  });

  it("retains stars on expanded infix arguments in both Scala dialects", async () => {
    const root = await parse("foo(a ++ b*)\nbar(a ++ b: _*)\nfoo(xs: _ *)\n");
    assert.deepEqual(
      root.descendantsOfType("vararg").map((node) => node.text),
      ["a ++ b*", "a ++ b: _*", "xs: _ *"],
    );
  });

  it("binds a colon argument to the right operand of an operator", async () => {
    const root = await parse("def f =\n  !a || xs.forall: x =>\n    g(x)\n");
    const expression = root.descendantsOfType("infix_expression")[0];
    assert.equal(expression.childForFieldName("right").type, "call_expression");
    assert.equal(
      expression.childForFieldName("right").descendantsOfType("colon_argument").length,
      1,
    );
  });

  it("continues word operators and symbolic operators across line breaks", async () => {
    const root = await parse(
      "object O:\n  def a =\n    xs getOrElse\n      fallback\n" +
        "  def b =\n    x\n    ||\n      y\n",
    );
    assert.equal(root.descendantsOfType("function_definition").length, 2);
    assert.deepEqual(
      root
        .descendantsOfType("infix_expression")
        .map((node) => node.childForFieldName("operator").text),
      ["getOrElse", "||"],
    );
  });

  it("attaches a braced match end marker to its match expression", async () => {
    const root = await parse(
      "object O:\n  def f = g {\n    v match\n    case r =>\n      if a then\n        b\n      else\n        c\n    end match\n  }\n",
    );
    assert.equal(root.descendantsOfType("end_marker")[0].parent.type, "match_expression");
  });

  it("binds multiplication inside addition", async () => {
    editor.setText("val value = a + b * c\n");
    await editor.languageMode.ready;
    const root = editor.languageMode.tree.rootNode;
    assert.equal(root.hasError, false);
    const expression = root
      .descendantsOfType("infix_expression")
      .find((node) => node.text === "a + b * c");
    assert.equal(expression.childForFieldName("left").text, "a");
    assert.equal(expression.childForFieldName("right").text, "b * c");
  });

  it("parses and scopes XML literals with Scala expressions", async () => {
    editor.setText('val page = <item id="one">{value}</item>\n');
    await editor.languageMode.ready;
    const root = editor.languageMode.tree.rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("xml_expression").length, 1);
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 12])
        .getScopesArray()
        .includes("entity.name.tag.scala"),
    );
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 17])
        .getScopesArray()
        .includes("entity.other.attribute-name.scala"),
    );
  });

  it("keeps Scala 2 export identifiers distinct from Scala 3 export clauses", async () => {
    editor.setText("package example.export\nobject A { export B.foo; val export = 1 }\n");
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    assert.equal(root.descendantsOfType("export_declaration").length, 1);
    const definition = root.descendantsOfType("val_definition")[0];
    assert.equal(definition.childForFieldName("pattern").text, "export");
  });

  it("keeps dedented enumerators inside a braced for comprehension", async () => {
    editor.setText("val result = for {\n    x <- xs\n  y <- ys\n} yield (x, y)\n");
    assert.equal(await editor.whenGrammarSettled(), true);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => !node.parent);
    assert.equal(root.hasError, false);
    assert.equal(
      root.descendantsOfType("enumerators")[0].descendantsOfType("enumerator").length,
      2,
    );
  });

  it("keeps multiple statements inside a braced typed lambda after a dedent", async () => {
    const root = await parse("val f = _.next { x: M.N =>\n    val a = 1\n  val b = 2\n}\n");
    const lambda = root.descendantsOfType("lambda_expression")[0];
    assert.deepEqual(
      lambda.descendantsOfType("val_definition").map((node) => node.text),
      ["val a = 1", "val b = 2"],
    );
  });

  it("recognizes wildcard and nested typed lambda parameters", async () => {
    const root = await parse(
      "xs.foreach { _: Int => println(1) }\nval h = { x: Int => y: Int => x + y }\n",
    );
    assert.equal(root.descendantsOfType("lambda_expression").length, 3);
    assert.deepEqual(root.descendantsOfType("ascription_expression"), []);
  });

  it("keeps comma-separated extends parents and their body in the enclosing object", async () => {
    const root = await parse(
      "object O:\n  class C extends A,\n    B:\n      def m = 1\n  val after = 2\n",
    );
    const object = root.descendantsOfType("object_definition")[0];
    const definition = object.descendantsOfType("class_definition")[0];
    assert.equal(definition.descendantsOfType("function_definition")[0].text, "def m = 1");
    assert.equal(object.descendantsOfType("val_definition")[0].text, "val after = 2");
    assert.deepEqual(definition.descendantsOfType("val_definition"), []);
  });

  it("binds a match expression to the body of a bracketed for", async () => {
    const root = await parse("for (x <- xs) x match { case _ => () }\n");
    const expression = root.descendantsOfType("for_expression")[0];
    assert.equal(expression.parent.id, root.id);
    assert.equal(expression.childForFieldName("body").type, "match_expression");
  });

  it("distinguishes Scala 2 given and enum names from Scala 3 definitions and patterns", async () => {
    const legacy = await parse("val given = 1\nval enum = 2\ndef f(given: Int) = given\n");
    assert.deepEqual(
      legacy
        .descendantsOfType("val_definition")
        .map((node) => node.childForFieldName("pattern").type),
      ["identifier", "identifier"],
    );
    assert.deepEqual(legacy.descendantsOfType("given_pattern"), []);
    const modern = await parse(
      "given item: A = value\nenum Color { case Red }\nvalue match { case given (A, B) => () }\n",
    );
    assert.equal(modern.descendantsOfType("given_definition").length, 1);
    assert.equal(modern.descendantsOfType("enum_definition").length, 1);
    assert.equal(
      modern.descendantsOfType("given_pattern")[0].childForFieldName("type").type,
      "tuple_type",
    );
  });
});
