const CAIXA_URL = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil';

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...extra,
  };
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const concurso = url.searchParams.get('concurso');
    const targetUrl = concurso
      ? `${CAIXA_URL}/${encodeURIComponent(concurso)}`
      : CAIXA_URL;

    try {
      const resp = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json, text/plain, */*',
          'Referer': 'https://loterias.caixa.gov.br/',
        },
      });

      const bodyText = await resp.text();
      return new Response(bodyText, {
        status: resp.status,
        headers: corsHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, max-age=0',
        }),
      });
    } catch (err) {
      return new Response(
        JSON.stringify({ erro: 'Falha ao consultar API da Caixa', detalhe: String(err) }),
        {
          status: 502,
          headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
        }
      );
    }
  },
};