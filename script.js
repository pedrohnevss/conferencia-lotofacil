// Configurações principais
const JOGO_FIXO = Object.freeze([1, 2, 5, 7, 8, 10, 11, 13, 15, 17, 19, 20, 22, 24, 25]);
const CONCURSO_INICIO = 3852;
const CONCURSO_LIMITE = 3875;
const TOTAL_JOGOS_REFERENCIA = CONCURSO_LIMITE - CONCURSO_INICIO + 1; // 24 jogos

// Opcional: preencha se tiver um Cloudflare Worker publicado; deixe vazio '' para usar só fontes públicas
const WORKER_CAIXA_URL = '';

// Histórico inicial já conferido (3852 a 3864)
const HISTORICO_INICIAL = Object.freeze({
    3856: 35 // 13 acertos em 16/12/2026
});

const STORAGE_ACUMULADO_KEY = 'lotofacil_acumulado_ganhos_v1';
const STORAGE_ULTIMO_RESULTADO_KEY = 'lotofacil_ultimo_resultado_cache_v1';

// Estado da aplicação
let ultimoResultado = null;

// Elementos do DOM
const gradeEl = document.getElementById('grade-dezenas');
const btnBuscar = document.getElementById('btn-buscar');
const alertaEl = document.getElementById('mensagem-alerta');
const statusAtualizacaoEl = document.getElementById('status-atualizacao');
const painelResultadoEl = document.getElementById('painel-resultado');
const infoConcursoEl = document.getElementById('info-concurso');
const infoDataEl = document.getElementById('info-data');
const listaSorteadasEl = document.getElementById('lista-sorteadas');
const totalAcertosEl = document.getElementById('total-acertos');
const faixaPremiacaoEl = document.getElementById('faixa-premiacao');
const valorPremioEl = document.getElementById('valor-premio');
const valorAcumuladoEl = document.getElementById('valor-acumulado');
const qtdConcursosGanhosEl = document.getElementById('qtd-concursos-ganhos');
const btnZerarAcumulado = document.getElementById('btn-zerar-acumulado');

// Elementos do painel de validade
const painelValidadeEl = document.getElementById('painel-validade');
const badgeStatusValidadeEl = document.getElementById('badge-status-validade');
const textoRestantesEl = document.getElementById('texto-restantes');
const subtextoValidadeEl = document.getElementById('subtexto-validade');
const barraPreenchimentoEl = document.getElementById('barra-preenchimento');

document.addEventListener('DOMContentLoaded', () => {
    carregarCacheLocal();
    renderizarGrade();
    atualizarPainelAcumulado();
    configurarEventos();
    buscarUltimoResultado();
});

function formatarDezena(num) {
    return String(num).padStart(2, '0');
}

function formatarMoeda(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

function carregarCacheLocal() {
    try {
        const cache = localStorage.getItem(STORAGE_ULTIMO_RESULTADO_KEY);
        if (cache) {
            ultimoResultado = JSON.parse(cache);
            renderizarGrade();
            processarConferencia();
        }
    } catch (e) {
        // Ignora cache inválido
    }
}

function renderizarGrade() {
    if (!gradeEl) return;
    gradeEl.innerHTML = '';

    for (let i = 1; i <= 25; i++) {
        const item = document.createElement('div');
        item.className = 'dezena-item';
        item.textContent = formatarDezena(i);

        const fazParteDoJogo = JOGO_FIXO.includes(i);
        if (fazParteDoJogo) {
            item.classList.add('selecionada');
        }

        if (ultimoResultado && fazParteDoJogo && ultimoResultado.dezenas.includes(i)) {
            item.classList.add('acertada');
        }

        gradeEl.appendChild(item);
    }
}

function configurarEventos() {
    btnBuscar.addEventListener('click', buscarUltimoResultado);

    btnZerarAcumulado.addEventListener('click', () => {
        if (confirm('Deseja realmente zerar o histórico de ganhos acumulados?')) {
            localStorage.removeItem(STORAGE_ACUMULADO_KEY);
            atualizarPainelAcumulado();
        }
    });
}

async function fetchComTimeout(url, timeoutMs = 8000) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const resp = await fetch(url, {
            cache: 'no-store',
            signal: controller.signal
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp;
    } finally {
        clearTimeout(id);
    }
}

async function consultarFontesOficiais() {
    const ts = Date.now();
    const urlCaixa = `https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil?_=${ts}`;
    const fontes = [];

    if (WORKER_CAIXA_URL) {
        fontes.push((async () => {
            const base = WORKER_CAIXA_URL.replace(/\/+$/, '');
            const resp = await fetchComTimeout(`${base}?_=${ts}`, 8000);
            const json = await resp.json();
            return normalizarCaixa(json, 'Cloudflare Worker');
        })());
    }

    // Fonte pública 1: AllOrigins (/get)
    fontes.push((async () => {
        const resp = await fetchComTimeout(`https://api.allorigins.win/get?url=${encodeURIComponent(urlCaixa)}&ts=${ts}`, 8000);
        const wrapper = await resp.json();
        const json = typeof wrapper.contents === 'string' ? JSON.parse(wrapper.contents) : wrapper.contents;
        return normalizarCaixa(json, 'AllOrigins');
    })());

    // Fonte pública 2: Espelho Heroku
    fontes.push((async () => {
        const resp = await fetchComTimeout(`https://loteriascaixa-api.herokuapp.com/api/lotofacil/latest?_=${ts}`, 8000);
        const json = await resp.json();
        if (!json || !json.concurso || !Array.isArray(json.dezenas) || json.dezenas.length < 15) {
            throw new Error('Formato inválido Heroku');
        }
        return {
            concurso: Number(json.concurso),
            data: json.data,
            dezenas: json.dezenas.map(Number).sort((a, b) => a - b),
            premiacoes: normalizarPremiacoes(json.premiacoes || json.listaRateioPremio),
            origem: 'API Espelho'
        };
    })());

    const resultados = await Promise.allSettled(fontes);
    const validos = resultados
        .filter(r => r.status === 'fulfilled' && r.value && r.value.concurso && r.value.dezenas.length === 15)
        .map(r => r.value);

    if (validos.length === 0) {
        throw new Error('Todas as fontes falharam.');
    }

    validos.sort((a, b) => b.concurso - a.concurso);
    return validos[0];
}

function normalizarCaixa(json, origem = 'Caixa Oficial') {
    if (!json || !json.numero || !Array.isArray(json.listaDezenas) || json.listaDezenas.length < 15) {
        throw new Error('Formato inválido Caixa');
    }
    return {
        concurso: Number(json.numero),
        data: json.dataApuracao,
        dezenas: json.listaDezenas.map(Number).sort((a, b) => a - b),
        premiacoes: normalizarPremiacoes(json.listaRateioPremio),
        origem
    };
}

function normalizarPremiacoes(lista) {
    const mapa = { 15: 0, 14: 0, 13: 0, 12: 0, 11: 0 };
    if (!Array.isArray(lista)) return mapa;

    lista.forEach(item => {
        const descricao = String(item.descricao || item.descricaoFaixa || '').toLowerCase();
        const faixa = Number(item.faixa);
        const valor = Number(item.valorPremio || 0);

        if (faixa === 1 || descricao.includes('15')) mapa[15] = valor;
        else if (faixa === 2 || descricao.includes('14')) mapa[14] = valor;
        else if (faixa === 3 || descricao.includes('13')) mapa[13] = valor;
        else if (faixa === 4 || descricao.includes('12')) mapa[12] = valor;
        else if (faixa === 5 || descricao.includes('11')) mapa[11] = valor;
    });

    return mapa;
}

async function buscarUltimoResultado() {
    ocultarAlerta();
    btnBuscar.disabled = true;
    btnBuscar.textContent = 'Buscando em tempo real...';
    statusAtualizacaoEl.textContent = 'A consultar fontes públicas...';

    try {
        const dados = await consultarFontesOficiais();
        ultimoResultado = dados;
        localStorage.setItem(STORAGE_ULTIMO_RESULTADO_KEY, JSON.stringify(dados));

        renderizarGrade