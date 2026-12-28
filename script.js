// Configurações principais
const JOGO_FIXO = Object.freeze([1, 2, 5, 7, 8, 10, 11, 13, 15, 17, 19, 20, 22, 24, 25]);
const CONCURSO_INICIO = 3852;
const CONCURSO_LIMITE = 3875;
const TOTAL_JOGOS_REFERENCIA = CONCURSO_LIMITE - CONCURSO_INICIO + 1; // 24 jogos

// Opcional: informe sua URL do Cloudflare Worker se tiver um publicado
const WORKER_CAIXA_URL = '';

// Histórico inicial já conferido (3852 a 3864)
const HISTORICO_INICIAL = Object.freeze({
    3856: 35
});

const STORAGE_ACUMULADO_KEY = 'lotofacil_acumulado_ganhos_v1';
const STORAGE_ULTIMO_RESULTADO_KEY = 'lotofacil_ultimo_resultado_cache_v1';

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

const painelValidadeEl = document.getElementById('painel-validade');
const badgeStatusValidadeEl = document.getElementById('badge-status-validade');
const textoRestantesEl = document.getElementById('texto-restantes');
const subtextoValidadeEl = document.getElementById('subtexto-validade');
const barraPreenchimentoEl = document.getElementById('barra-preenchimento');

document.addEventListener('DOMContentLoaded', () => {
    atualizarDestaquesGrade();
    atualizarPainelAcumulado();
    configurarEventos();

    try {
        carregarCacheLocal();
    } catch (e) {
        // Ignora cache inválido
    }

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

function atualizarDestaquesGrade() {
    if (!gradeEl) return;
    const itens = gradeEl.querySelectorAll('.dezena-item');

    itens.forEach((item) => {
        const num = Number(item.dataset.num);
        const fazParte = JOGO_FIXO.includes(num);
        const acertou = Boolean(ultimoResultado && fazParte && ultimoResultado.dezenas.includes(num));

        item.classList.toggle('selecionada', fazParte);
        item.classList.toggle('acertada', acertou);
    });
}

function carregarCacheLocal() {
    const cache = localStorage.getItem(STORAGE_ULTIMO_RESULTADO_KEY);
    if (!cache) return;

    const parsed = JSON.parse(cache);
    if (parsed && parsed.concurso && Array.isArray(parsed.dezenas)) {
        ultimoResultado = parsed;
        atualizarDestaquesGrade();
        processarConferencia();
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

    fontes.push((async () => {
        const resp = await fetchComTimeout(`https://api.allorigins.win/get?url=${encodeURIComponent(urlCaixa)}&ts=${ts}`, 8000);
        const wrapper = await resp.json();
        const json = typeof wrapper.contents === 'string' ? JSON.parse(wrapper.contents) : wrapper.contents;
        return normalizarCaixa(json, 'AllOrigins');
    })());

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
    statusAtualizacaoEl.textContent = 'Consultando fontes públicas...';

    try {
        const dados = await consultarFontesOficiais();
        ultimoResultado = dados;
        localStorage.setItem(STORAGE_ULTIMO_RESULTADO_KEY, JSON.stringify(dados));

        atualizarDestaquesGrade();
        processarConferencia();

        const agora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        statusAtualizacaoEl.textContent = `Atualizado às ${agora} • Fonte: ${dados.origem}`;
    } catch (erro) {
        console.error('Falha na consulta:', erro);
        mostrarAlerta('Não foi possível obter o resultado oficial agora. Verifique a conexão ou tente novamente.');
        statusAtualizacaoEl.textContent = ultimoResultado
            ? `Exibindo último cache salvo (Concurso #${ultimoResultado.concurso}).`
            : 'Sem resultado em cache no momento.';
    } finally {
        btnBuscar.disabled = false;
        btnBuscar.textContent = 'Atualizar Resultado Agora';
    }
}

function atualizarPainelValidade(concursoAtual) {
    const restantes = CONCURSO_LIMITE - concursoAtual;

    painelValidadeEl.classList.remove('alerta-renovar', 'vencido');
    badgeStatusValidadeEl.classList.remove('ok', 'atencao', 'expirado');
    barraPreenchimentoEl.classList.remove('atencao', 'expirado');

    const jogosDisputados = Math.max(0, Math.min(TOTAL_JOGOS_REFERENCIA, concursoAtual - CONCURSO_INICIO + 1));
    const percentual = Math.round((jogosDisputados / TOTAL_JOGOS_REFERENCIA) * 100);
    barraPreenchimentoEl.style.width = `${percentual}%`;

    if (restantes > 3) {
        badgeStatusValidadeEl.textContent = 'Ativo';
        badgeStatusValidadeEl.classList.add('ok');
        textoRestantesEl.textContent = `Faltam ${restantes} concursos para renovar`;
        subtextoValidadeEl.textContent = `Jogo ${jogosDisputados} de ${TOTAL_JOGOS_REFERENCIA} • Válido de #${CONCURSO_INICIO} até #${CONCURSO_LIMITE}`;
    } else if (restantes > 0) {
        painelValidadeEl.classList.add('alerta-renovar');
        badgeStatusValidadeEl.textContent = 'Renovar em breve';
        badgeStatusValidadeEl.classList.add('atencao');
        barraPreenchimentoEl.classList.add('atencao');
        textoRestantesEl.textContent = restantes === 1
            ? 'Atenção: falta apenas 1 concurso!'
            : `Atenção: faltam apenas ${restantes} concursos!`;
        subtextoValidadeEl.textContent = `Jogo ${jogosDisputados} de ${TOTAL_JOGOS_REFERENCIA} • Renovar após #${CONCURSO_LIMITE}`;
    } else if (restantes === 0) {
        painelValidadeEl.classList.add('alerta-renovar');
        badgeStatusValidadeEl.textContent = 'Último Jogo';
        badgeStatusValidadeEl.classList.add('atencao');
        barraPreenchimentoEl.classList.add('atencao');
        textoRestantesEl.textContent = `Este é o último concurso válido (#${CONCURSO_LIMITE})!`;
        subtextoValidadeEl.textContent = 'Providencie a renovação para o próximo sorteio.';
    } else {
        painelValidadeEl.classList.add('vencido');
        badgeStatusValidadeEl.textContent = 'Vencido';
        badgeStatusValidadeEl.classList.add('expirado');
        barraPreenchimentoEl.classList.add('expirado');
        textoRestantesEl.textContent = `Jogo vencido há ${Math.abs(restantes)} ${Math.abs(restantes) === 1 ? 'concurso' : 'concursos'}!`;
        subtextoValidadeEl.textContent = `Era válido até #${CONCURSO_LIMITE} • Último sorteio: #${concursoAtual}`;
    }
}

function processarConferencia() {
    if (!ultimoResultado) return;

    infoConcursoEl.textContent = `Concurso #${ultimoResultado.concurso}`;
    infoDataEl.textContent = `Sorteio: ${ultimoResultado.data}`;

    atualizarPainelValidade(ultimoResultado.concurso);

    listaSorteadasEl.innerHTML = '';
    let acertos = 0;

    ultimoResultado.dezenas.forEach(num => {
        const bola = document.createElement('span');
        bola.className = 'bola';
        bola.textContent = formatarDezena(num);

        if (JOGO_FIXO.includes(num)) {
            bola.classList.add('acerto');
            acertos++;
        }

        listaSorteadasEl.appendChild(bola);
    });

    totalAcertosEl.textContent = acertos;
    const textoPremio = obterFaixaPremiacao(acertos);
    const valorGanho = acertos >= 11 ? (ultimoResultado.premiacoes[acertos] || 0) : 0;

    faixaPremiacaoEl.textContent = textoPremio;
    valorPremioEl.textContent = formatarMoeda(valorGanho);

    const premiado = acertos >= 11;
    totalAcertosEl.classList.toggle('premiado', premiado);
    faixaPremiacaoEl.classList.toggle('premiado', premiado);
    valorPremioEl.classList.toggle('premiado', premiado);

    if (premiado) {
        registrarGanhoNoAcumulado(ultimoResultado.concurso, valorGanho);
    }

    painelResultadoEl.classList.remove('oculto');
}

function registrarGanhoNoAcumulado(numeroConcurso, valorGanho) {
    const historico = obterHistoricoAcumulado();
    if (!Object.prototype.hasOwnProperty.call(historico, numeroConcurso)) {
        historico[numeroConcurso] = valorGanho;
        localStorage.setItem(STORAGE_ACUMULADO_KEY, JSON.stringify(historico));
        atualizarPainelAcumulado();
    }
}

function obterHistoricoAcumulado() {
    try {
        const salvo = localStorage.getItem(STORAGE_ACUMULADO_KEY);
        const historicoLocal = salvo ? JSON.parse(salvo) : {};
        return { ...HISTORICO_INICIAL, ...historicoLocal };
    } catch (e) {
        return { ...HISTORICO_INICIAL };
    }
}

function atualizarPainelAcumulado() {
    const historico = obterHistoricoAcumulado();
    const valores = Object.values(historico);
    const total = valores.reduce((soma, val) => soma + Number(val || 0), 0);
    const qtd = valores.length;

    valorAcumuladoEl.textContent = formatarMoeda(total);
    qtdConcursosGanhosEl.textContent = qtd === 1
        ? '1 concurso premiado'
        : `${qtd} concursos premiados`;
}

function obterFaixaPremiacao(acertos) {
    switch (acertos) {
        case 15: return '15 acertos (Prêmio Principal)';
        case 14: return '14 acertos';
        case 13: return '13 acertos';
        case 12: return '12 acertos';
        case 11: return '11 acertos';
        default: return 'Sem premiação';
    }
}

function mostrarAlerta(mensagem) {
    alertaEl.textContent = mensagem;
    alertaEl.classList.remove('oculto');
}

function ocultarAlerta() {
    alertaEl.classList.add('oculto');
    alertaEl.textContent = '';
}