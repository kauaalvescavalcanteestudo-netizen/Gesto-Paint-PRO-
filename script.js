const videoElement = document.getElementById('webcam');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const cursor = document.getElementById('cursor');
const modeIndicator = document.getElementById('mode-indicator');
const statusDiv = document.getElementById('status');

canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

let desenhando = false;
let points = [];
let color = '#e74c3c';
let modoAtual = 'idle';
let frameCount = 0;

// ===== HISTÓRICO (UNDO/REDO) =====
const historico = [];
const refazos = [];
const MAX_HISTORICO = 20;

function salvarHistorico() {
    historico.push(canvas.toDataURL());
    if (historico.length > MAX_HISTORICO) historico.shift();
    refazos.length = 0;
    statusDiv.textContent = `Histórico: ${historico.length}`;
}

function desfazer() {
    if (historico.length > 0) {
        refazos.push(canvas.toDataURL());
        const imageData = new Image();
        imageData.src = historico.pop();
        imageData.onload = () => ctx.drawImage(imageData, 0, 0);
    }
}

function refazer() {
    if (refazos.length > 0) {
        historico.push(canvas.toDataURL());
        const imageData = new Image();
        imageData.src = refazos.pop();
        imageData.onload = () => ctx.drawImage(imageData, 0, 0);
    }
}

// ===== SUAVIZAÇÃO =====
function drawSmooth(ctx, pts) {
    if (pts.length < 3) return;

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);

    for (let i = 1; i < pts.length - 2; i++) {
        let xc = (pts[i].x + pts[i + 1].x) / 2;
        let yc = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }

    ctx.stroke();
}

// ===== DETECÇÃO DE GESTOS =====
function detectarGesto(hand) {
    const indicador = hand[8];
    const polegar = hand[4];
    const medio = hand[12];
    const anelar = hand[16];
    const mindinho = hand[20];

    // distâncias
    const distPinch = Math.hypot(indicador.x - polegar.x, indicador.y - polegar.y);
    const distColor = Math.hypot(indicador.x - medio.x, indicador.y - medio.y);

    // contar dedos levantados (principais)
    let dedosLevantados = 0;
    if (indicador.y < hand[6].y) dedosLevantados++;
    if (medio.y < hand[10].y) dedosLevantados++;
    if (anelar.y < hand[14].y) dedosLevantados++;
    if (mindinho.y < hand[18].y) dedosLevantados++;

    // gesto: mão aberta (todos os dedos levantados)
    if (dedosLevantados === 4 && distPinch > 0.08) {
        return { tipo: 'limpar', ativo: true };
    }

    // gesto: dois dedos próximos (mudar cor)
    if (distColor < 0.04) {
        return { tipo: 'cor', ativo: true };
    }

    // gesto: mão fechada (nenhum dedo levantado)
    if (dedosLevantados === 0 && distPinch > 0.08) {
        return { tipo: 'borracha', ativo: true };
    }

    // gesto: pinça (indicador e polegar próximos)
    if (distPinch < 0.05) {
        return { tipo: 'desenho', ativo: true, distPinch };
    }

    return { tipo: 'idle', ativo: false };
}

// ===== ATUALIZAR INDICADOR =====
function atualizarModo(tipo) {
    if (tipo === modoAtual) return;

    modoAtual = tipo;
    modeIndicator.className = '';
    
    switch(tipo) {
        case 'desenho':
            modeIndicator.textContent = '✏️ DESENHANDO';
            modeIndicator.classList.add('drawing');
            break;
        case 'borracha':
            modeIndicator.textContent = '🧹 BORRACHA';
            modeIndicator.classList.add('erasing');
            break;
        case 'cor':
            modeIndicator.textContent = '🎨 NOVA COR';
            modeIndicator.classList.add('color');
            break;
        case 'limpar':
            modeIndicator.textContent = '🗑️ LIMPAR';
            break;
        default:
            modeIndicator.textContent = '👋 Posicione a mão';
    }
}

// ===== MAIN =====
function onResults(results) {
    frameCount++;

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        atualizarModo('idle');
        return;
    }

    try {
        const hand = results.multiHandLandmarks[0];
        const indicador = hand[8];

        const x = (1 - indicador.x) * canvas.width;
        const y = indicador.y * canvas.height;

        // cursor
        cursor.style.left = x + 'px';
        cursor.style.top = y + 'px';

        const gesto = detectarGesto(hand);
        atualizarModo(gesto.tipo);

        // espessura dinâmica baseada na pinça
        if (gesto.tipo === 'desenho') {
            ctx.lineWidth = Math.max(2, gesto.distPinch * 200);
        }
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // AÇÕES =====
        if (gesto.tipo === 'limpar') {
            salvarHistorico();
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }

        if (gesto.tipo === 'cor') {
            color = `hsl(${Math.random()*360}, 100%, 50%)`;
        }

        ctx.strokeStyle = gesto.tipo === 'borracha' ? "white" : color;

        // Desenhar
        if (gesto.tipo === 'desenho' && gesto.ativo) {
            cursor.style.background = color;

            if (!desenhando) {
                desenhando = true;
                points = [];
                salvarHistorico();
            }

            if (points.length < 100) { // limite de pontos para performance
                points.push({ x, y });
                drawSmooth(ctx, points);
            }

        } else {
            if (desenhando) {
                desenhando = false;
                points = [];
            }
            cursor.style.background = 'transparent';
        }

    } catch (error) {
        console.error('Erro ao processar gesto:', error);
    }
}

// ===== MEDIAPIPE =====
async function inicializarMediaPipe() {
    try {
        if (typeof Hands === 'undefined') {
            throw new Error('MediaPipe Hands não carregado');
        }

        const hands = new Hands({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/` + file
        });

        hands.setOptions({
            maxNumHands: 1,
            modelComplexity: 1,
            minDetectionConfidence: 0.7,
            minTrackingConfidence: 0.7
        });

        hands.onResults(onResults);

        // ===== CAMERA =====
        if (typeof Camera === 'undefined') {
            throw new Error('MediaPipe Camera Utils não carregado');
        }

        const camera = new Camera(videoElement, {
            onFrame: async () => {
                await hands.send({ image: videoElement });
            },
            width: 640,
            height: 480
        });

        camera.start();
        statusDiv.textContent = '✓ Câmera ativa';

    } catch (error) {
        console.error('Erro ao inicializar:', error);
        statusDiv.textContent = '❌ Erro: ' + error.message;
        alert('Erro ao carregar MediaPipe. Verifique sua conexão.');
    }
}

// ===== TECLADO =====
window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();

    if (key === 's') {
        e.preventDefault();
        const link = document.createElement("a");
        link.download = `desenho_${Date.now()}.png`;
        link.href = canvas.toDataURL();
        link.click();
    }

    if (key === 'z') {
        e.preventDefault();
        desfazer();
    }

    if (key === 'y') {
        e.preventDefault();
        refazer();
    }
});

// ===== RESIZE =====
window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
});

// ===== INICIAR =====
inicializarMediaPipe();