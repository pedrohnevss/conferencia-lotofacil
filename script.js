// Jogo fixo imutável do mês
const JOGO_FIXO = Object.freeze([1, 2, 5, 7, 8, 10, 11, 13, 15, 17, 19, 20, 22, 24, 25]);
const STORAGE_ACUMULADO_KEY = 'lotofacil_acumulado_ganhos_v1';

// Estado da aplicação
let ultimoResultado = null;

// Elementos do DOM
const gradeEl = document.getElementById('grade-dezenas');
const btnBuscar = document.getElementById('btn-buscar');
const alertaEl = document.getElementById('mensagem-alerta');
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

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
    renderizarGrade();
    atualizarPainelAcumulado();
    configurarEventos();
});

// Formata número com zero à esquerda (ex: 1 -> "01")
function formatarDezena(num) {
    return String(num).padStart(2, '0');
}

// Formata valor financeiro em Reais (BRL)
function formatarMoeda(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

// Renderiza a grade das 25 dezenas (bloqueada para alteração)
function renderizarGrade() {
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

// Consulta APIs oficiais espelho da Caixa com rateio de premiação
async function buscarUltimoResultado() {
    ocultarAlerta();
    btnBuscar.disabled = true;
    btnBuscar.textContent = 'Buscando...';

    try {
        const dados = await consultarFontesOficiais();
        ultimoResultado = dados;
        renderizarGrade();
        processarConferencia();
    } catch (erro) {
        console.error('Falha na consulta:', erro);
        mostrarAlerta('Não foi possível obter o resultado oficial no momento. Tente novamente em instantes.');
    } finally {
        btnBuscar.disabled = false;
        btnBuscar.textContent = 'Buscar Último Resultado';
    }
}

// Busca os dados oficiais incluindo a tabela de rateio de prêmios
async function consultarFontesOficiais() {
    // Fonte 1: API pública espelho dos resultados da Caixa
    try {
        const resp = await fetch('https://loteriascaixa-api.herokuapp.com/api/lotofacil/latest', {
            cache: 'no-store'
        });
        if (resp.ok) {
            const json = await resp.json();
            if (json && json.concurso && Array.isArray(json.dezenas)) {
                return {
                    concurso: Number(json.concurso),
                    data: json.data,
                    dezenas: json.dezenas.map(Number).sort((a, b) => a - b),
                    premiacoes: normalizarPremiacoes(json.premiacoes || json.listaRateioPremio)
                };
            }
        }
    } catch (e) {
        console.warn('Fonte primária indisponível, tentando fonte oficial alternativa...');
    }

    // Fonte 2 (Fallback): Endpoint oficial da Caixa via Proxy CORS
    const urlCaixa = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil';
    const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(urlCaixa)}`;
    
    const respFallback = await fetch(proxyUrl, { cache: 'no-store' });
    if (!respFallback.ok) {
        throw new Error('Erro na resposta do servidor alternativo');
    }

    const wrapper = await respFallback.json();
    const jsonCaixa = JSON.parse(wrapper.contents);

    if (!jsonCaixa || !jsonCaixa.numero || !Array.isArray(jsonCaixa.listaDezenas)) {
        throw new Error('Formato de dados inválido recebido da Caixa');
    }

    return {
        concurso: Number(jsonCaixa.numero),
        data: jsonCaixa.dataApuracao,
        dezenas: jsonCaixa.listaDezenas.map(Number).sort((a, b) => a - b),
        premiacoes: normalizarPremiacoes(jsonCaixa.listaRateioPremio)
    };
}

// Mapeia o valor pago por faixa de acertos (15, 14, 13, 12, 11)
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

// Compara o jogo fixo com o resultado e atualiza premiação + acumulado
function processarConferencia() {
    if (!ultimoResultado) return;

    infoConcursoEl.textContent = `Concurso ${ultimoResultado.concurso}`;
    infoDataEl.textContent = `Sorteio: ${ultimoResultado.data}`;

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

    if (acertos >= 11) {
        totalAcertosEl.classList.add('premiado');
        faixaPremiacaoEl.classList.add('premiado');
        valorPremioEl.classList.add('premiado');

        // Registra o ganho no acumulado (evitando duplicar o mesmo concurso)
        registrarGanhoNoAcumulado(ultimoResultado.concurso, valorGanho);
    } else {
        totalAcertosEl.classList.remove('premiado');
        faixaPremiacaoEl.classList.remove('premiado');
        valorPremioEl.classList.remove('premiado');
    }

    painelResultadoEl.classList.remove('oculto');
}

// Salva no LocalStorage o histórico de concursos premiados sem duplicidade
function registrarGanhoNoAcumulado(numeroConcurso, valorGanho) {
    const historico = obterHistoricoAcumulado();
    
    // Só adiciona se esse concurso ainda não foi contabilizado
    if (!historico[numeroConcurso]) {
        historico[numeroConcurso] = valorGanho;
        localStorage.setItem(STORAGE_ACUMULADO_KEY, JSON.stringify(historico));
        atualizarPainelAcumulado();
    }
}

function obterHistoricoAcumulado() {
    try {
        const salvo = localStorage.getItem(STORAGE_ACUMULADO_KEY);
        return salvo ? JSON.parse(salvo) : {};
    } catch (e) {
        return {};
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