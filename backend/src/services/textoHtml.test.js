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

test("desfaz escape duplo vindo do checklist automático (&amp;ndash; e &lt;br&gt;)", () => {
  assert.equal(
    textoDeHtml("Bom &amp;ndash; presente e leg&amp;iacute;vel.&lt;br&gt;&lt;br&gt;Cliente: RIBEIRAO DAS NEVES&lt;br&gt;Obs"),
    "Bom – presente e legível.\n\nCliente: RIBEIRAO DAS NEVES\nObs"
  );
});

test("não apaga texto com sinais de comparação que não são tags", () => {
  assert.equal(textoDeHtml("temperatura &lt; 5 e pressão &gt; 2"), "temperatura < 5 e pressão > 2");
  assert.equal(textoDeHtml("AT&amp;amp;T"), "AT&T");
});
