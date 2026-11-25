# Módulo fiscal: NF-e (55) e NFC-e (65)

Emissão direta na SEFAZ, sem API paga. O único custo é o certificado A1 de cada loja.
Funciona para MEI, Simples Nacional, Simples com excesso de sublimite e Regime Normal
(Presumido/Real), em qualquer UF.

## Ligar numa loja (uma vez)

1. **Banco**: Supabase > SQL Editor > cole `supabase/migrations/006_fiscal.sql` > Run.
   Só cria tabelas novas e não mexe em vendas, produtos nem clientes.
2. **Vercel**: Settings > Environment Variables > `FISCAL_CHAVE` = texto aleatório com 32 ou mais caracteres.
   Faça o redeploy. **Nunca troque essa chave**: ela abre o certificado e o CSC guardados.
   Use uma chave diferente para cada cliente.
3. **PDV > Notas fiscais > Configuração**:
   - regime (CRT) e dados do emitente, iguais ao cartão CNPJ (o CEP preenche o código IBGE);
   - certificado A1 (.pfx) e a senha dele;
   - CSC de homologação e de produção (gerados no portal da SEFAZ do estado; usados só na NFC-e);
   - responsável técnico: CNPJ de quem fez o sistema (vários estados exigem);
   - "Testar SEFAZ" precisa responder 107 (serviço em operação).
4. **Tributação dos produtos**: NCM por categoria (tem sugestão) e ajuste item a item.
   Produto sem NCM bloqueia a nota com aviso. **O contador confirma NCM, CSOSN/CST e CFOP.**
5. Emita algumas notas em **homologação**, cancele uma, faça uma carta de correção e
   inutilize um número. Depois troque para **produção**.

## No dia a dia

- **PDV, F2**: escolha NFC-e, NF-e (abre o formulário do destinatário) ou Não fiscal.
  Se a nota falhar, a venda continua salva e dá para tentar de novo.
- **SEFAZ fora do ar**: a NFC-e sai em contingência off-line e o QR Code vale.
  Transmita em até 24h pelo botão em Notas fiscais. A NF-e tenta a SVC sozinha.
- **Notas fiscais**: reimprimir DANFE, baixar XML, consultar, cancelar, carta de correção,
  reenviar rejeitada, inutilizar números e baixar o .zip mensal para o contador.

## Onde está o código

| Arquivo | O que faz |
|---|---|
| `api/_lib/fiscal/nota.js` | Monta o XML 4.00 (NF-e/NFC-e) e o QR Code v2/v3 |
| `api/_lib/fiscal/tributos.js` | ICMS (CSOSN/CST), PIS/COFINS, DIFAL e IBPT por regime |
| `api/_lib/fiscal/assinatura.js` | Assinatura XMLDSig (RSA-SHA1, C14N) |
| `api/_lib/fiscal/certificado.js` | Abre o .pfx e cifra os segredos com AES-256-GCM |
| `api/_lib/fiscal/sefaz.js` | SOAP 1.2 com TLS mútuo; URLs dos 27 estados e da SVC |
| `api/_lib/fiscal/sefaz-urls.json` | Tabela de endereços (fonte: projeto sped-nfe) |
| `api/_lib/fiscal/rotas.js` | Rotas `/api/fiscal/*` (todas exigem login) |
| `src/fiscal/*`, `src/pages/Fiscal.jsx` | Telas, DANFE 80mm e A4 |

Testado: XMLs de 8 cenários validados contra os XSD oficiais (PL_009_V4); assinaturas
conferidas; fluxo completo (emitir, rejeitar e reenviar, contingência, cancelar, CC-e,
inutilizar) contra uma SEFAZ simulada. Conexão real com a SEFAZ de homologação conferida
(ela recusa certificado que não é ICP-Brasil, como esperado).

## Fora do escopo por enquanto

- **IBS/CBS (reforma tributária)**: grupos novos da NT 2025.002. Para o Simples não são
  exigidos em 2026; para o Regime Normal, confirmar com o contador antes de ir para produção.
- ICMS-ST como substituto (CSOSN 201/202/203, CST 10/30/70). Revenda com ST já retido
  (CSOSN 500 / CST 60) funciona.
- Devolução, NF-e de entrada e manifestação do destinatário.
