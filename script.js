// Configurações e constantes do sistema
const JOGO_INICIAL = [1, 2, 5, 7, 8, 10, 11, 13, 15, 17, 19, 20, 22, 24, 25];
const MIN_DEZENAS = 15;
const MAX_DEZENAS = 20;
const STORAGE_KEY = 'lotofacil_jogo_salvo_v1';

// Estado da aplicação
let dezenasSelecionadas = [];
let ultimoResultado = null;

// Elementos do DOM
const gradeEl = document.getElementById('grade-dezenas');
const contadorEl = document.getElementById('contador-dezenas');
const btnRestaurar = document.getElementById('btn-restaurar');
const btnBuscar = document.getElementById('btn-buscar');
const alertaEl = document.getElementById('mensagem-alerta');
const painelResultadoEl = document.getElementById('painel-resultado');
const infoConcursoEl = document.getElementById('info-concurso');
const infoDataEl = document.getElementById('info-data');
const listaSorteadasEl = document.getElementById('lista-sorteadas');
const totalAcertosEl = document.getElementById('total-acertos');
const faixaPremiacaoEl = document.getElementById('faixa-premiacao');

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
    carregarJogoSalvo();
    renderizarGrade();
    configurarEventos();
});

// Carrega as dezenas do LocalStorage ou usa o jogo inicial
function carregarJogoSalvo() {
    try {
        const salvo = localStorage.getItem(STORAGE_KEY);
        if (salvo) {
            const parsed = JSON.parse(salvo);
            if (Array.isArray(parsed) && parsed.length >= MIN_DEZENAS && parsed.length <= MAX_DEZENAS) {
                dezenasSelecionadas = parsed;
                return;
            }
        }
    } catch (e) {
        console.warn('Erro ao ler LocalStorage, carregando jogo padrão.', e);
    }
    dezenasSelecionadas = [...JOGO_INICIAL];
    salvarJogo();
}

// Salva as dezenas atuais no LocalStorage
function salvarJogo() {
    dezenasSelecionadas.sort((a, b) => a - b);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dezenasSelecionadas));
}

// Formata número com zero à esquerda (ex: 1 -> "01")
function formatarDezena(num) {
    return String(num).padStart(2, '0');
}

// Renderiza os botões de 01 a 25 na grade
function renderizarGrade() {
    gradeEl.innerHTML = '';

    for (let i = 1; i <= 25; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dezena-btn';
        btn.textContent = formatarDezena(i);
        btn.dataset.numero = i;

        const estaSelecionada = dezenasSelecionadas.includes(i);
        if (estaSelecionada) {
            btn.classList.add('selecionada');
        }

        // Se já houver um resultado carregado, destaca os acertos
        if (ultimoResultado && estaSelecionada && ultimoResultado.dezenas.includes(i)) {
            btn.classList.add('acertada');
        }

        btn.addEventListener('click', () => alternarDezena(i));
        gradeEl.appendChild(btn);
    }

    atualizarContador();
}

// Seleciona ou desmarca uma dezena respeitando os limites de 15 a 20
function alternarDezena(numero) {
    ocultarAlerta();
    const index = dezenasSelecionadas.indexOf(numero);

    if (index > -1) {
        // Tentando desmarcar
        if (dezenasSelecionadas.length <= MIN_DEZENAS) {
            mostrarAlerta(`O jogo deve ter no mínimo ${MIN_DEZENAS} dezenas.`);
            return;
        }
        dezenasSelecionadas.splice(index, 1);
    } else {
        // Tentando marcar
        if (dezenasSelecionadas.length >= MAX_DEZENAS) {
            mostrarAlerta(`O limite máximo é de ${MAX_DEZENAS} dezenas por jogo.`);
            return;
        }
        dezenasSelecionadas.push(numero);
    }

    salvarJogo();
    renderizarGrade();

    // Atualiza a conferência automaticamente se um resultado já tiver sido buscado
    if (ultimoResultado) {
        processarConferencia();
    }
}

// Atualiza o texto informativo de quantidade de dezenas
function atualizarContador() {
    const qtd = dezenasSelecionadas.length;
    contadorEl.textContent = `${qtd} dezenas selecionadas (Mín: ${MIN_DEZENAS} | Máx: ${MAX_DEZENAS})`;
}

// Configura os eventos dos botões principais
function configurarEventos() {
    btnRestaurar.addEventListener('click', () => {
        ocultarAlerta();
        dezenasSelecionadas = [...JOGO_INICIAL];
        salvarJogo();
        renderizarGrade();

        if (ultimoResultado) {
            processarConferencia();
        }
    });

    btnBuscar.addEventListener('click', buscarUltimoResultado);
}

// Consulta APIs oficiais espelho da Caixa para obter o último resultado real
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
        mostrarAlerta('Não foi possível obter o resultado oficial no momento. Verifique sua conexão e tente novamente.');
    } finally {
        btnBuscar.disabled = false;
        btnBuscar.textContent = 'Buscar Último Resultado';
    }
}

// Tenta a API primária e, se falhar, aciona a fonte secundária oficial da Caixa via proxy
async function consultarFontesOficiais() {
    // Fonte 1: API pública espelho dos resultados da Caixa (CORS habilitado)
    try {
        const resp = await fetch('https://loteriascaixa-api.herokuapp.com/api/lotofacil/latest', {
            cache: 'no-store'
        });
        if (resp.ok) {
            const json = await resp.json();
            if (json && json.concurso && Array.isArray(json.dezenas)) {
                return {
                    concurso: json.concurso,
                    data: json.data,
                    dezenas: json.dezenas.map(Number).sort((a, b) => a - b)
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
        concurso: jsonCaixa.numero,
        data: jsonCaixa.dataApuracao,
        dezenas: jsonCaixa.listaDezenas.map(Number).sort((a, b) => a - b)
    };
}

// Compara o jogo do usuário com o resultado oficial e exibe na tela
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

        if (dezenasSelecionadas.includes(num)) {
            bola.classList.add('acerto');
            acertos++;
        }

        listaSorteadasEl.appendChild(bola);
    });

    totalAcertosEl.textContent = acertos;
    const textoPremio = obterFaixaPremiacao(acertos);
    faixaPremiacaoEl.textContent = textoPremio;

    // Destaca em verde se houve premiação (11 a 15 pontos)
    if (acertos >= 11) {
        totalAcertosEl.classList.add('premiado');
        faixaPremiacaoEl.classList.add('premiado');
    } else {
        totalAcertosEl.classList.remove('premiado');
        faixaPremiacaoEl.classList.remove('premiado');
    }

    painelResultadoEl.classList.remove('oculto');
}

// Retorna a faixa correspondente conforme as regras da Lotofácil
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