import { test } from "node:test";
import assert from "node:assert/strict";
import { textoDeHtml } from "./textoHtml.js";

test("decodifica acentos e pontuação vindos como entidades HTML", () => {
  assert.equal(
    textoDeHtml("Solicito manuten&ccedil;&atilde;o preventiva, a mesma est&aacute; dando falha; necess&aacute;rio trocar"),
    "Solicito manutenção preventiva, a mesma está dando falha; necessário trocar"
  );
  assert.equal(textoDeHtml("n&ordm; 5 &amp; &quot;teste&quot; &#231;&#xE9; &Eacute;"), 'nº 5 & "teste" çé É');
});

test("remove tags e transforma quebras em linhas", () => {
  assert.equal(textoDeHtml("<p>Linha 1</p><p>Linha&nbsp;2<br/>Linha 3</p>"), "Linha 1\nLinha 2\nLinha 3");
});

test("mantém entidade desconhecida e trata nulo", () => {
  assert.equal(textoDeHtml("a &foo; b"), "a &foo; b");
  assert.equal(textoDeHtml(null), null);
});
