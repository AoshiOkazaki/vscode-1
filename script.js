// --- 1. 定数と変数設定 ---
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// ゲーム定数（難易度調整：少し速度を落とし物理バランスをマイルド化）
const GRAVITY = 2100;
const JUMP_V = -820;
const BASE_SPEED = 280; // 初速を遅くして操作に余裕を持たせる

// 状態変数
let state = 'start'; // 'start', 'playing', 'gameover'
let score = 0;
let highScore = parseInt(localStorage.getItem('tobe_bouningen_highscore')) || 0;
document.getElementById('highScoreText').innerText = highScore;

let speedMultiplier = 1.0;
let gameOverTime = 0;

// オブジェクト管理
let platforms = [];
let particles = [];

let camera = { x: 0, y: 0 };

// プレイヤーオブジェクト
let player = {
    x: 0, y: 0,
    vy: 0,
    isJumping: false,
    onIce: false
};

// --- 2. 音声 (Web Audio API) ---
let audioCtx;
function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function playSound(type) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    if (type === 'jump') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(300, t);
        osc.frequency.exponentialRampToValueAtTime(800, t + 0.1);
        gain.gain.setValueAtTime(0.05, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        osc.start(t);
        osc.stop(t + 0.1);
    } else if (type === 'explode') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, t);
        osc.frequency.exponentialRampToValueAtTime(10, t + 0.4);
        gain.gain.setValueAtTime(0.15, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        osc.start(t);
        osc.stop(t + 0.4);
    }
}

// --- 3. ゲームリセット・初期化 ---
let currentX = 0;
let currentY = 0;

function initGame() {
    score = 0;
    speedMultiplier = 1.0;
    document.getElementById('scoreText').innerText = score;
    
    platforms = [];
    particles = [];
    
    // 最初のスタート台座 (広めで安全)
    currentX = 50;
    currentY = canvas.height * 0.65;
    
    platforms.push({
        x: currentX,
        y: currentY,
        width: 900,
        height: 1500,
        isIce: false,
        visited: true,
        spike: null
    });
    
    currentX += 900;
    
    // 初期状態のプレイヤー
    player.x = 250;
    player.y = currentY;
    player.vy = 0;
    player.isJumping = false;
    player.onIce = false;
    
    // カメラ初期位置
    camera.x = player.x - canvas.width * 0.3;
    camera.y = player.y - canvas.height * 0.65;
    
    // 画面リセット
    document.getElementById('startScreen').classList.add('opacity-0', 'pointer-events-none');
    document.getElementById('gameOverScreen').classList.add('opacity-0', 'pointer-events-none');
    document.getElementById('gameContainer').classList.remove('shake');
    
    state = 'playing';
    
    // 初期足場を先読み生成
    for(let i=0; i<6; i++) {
        generatePlatform();
    }
}

// --- 4. ギミック(足場)のランダム生成（易しく調整） ---
function generatePlatform() {
    const r = Math.random();
    let type = 'normal';
    
    // 最初（10段未満）はノーマルな階段のみで優しく
    if (score >= 10) {
        if (r < 0.08) type = 'hole';       // 穴
        else if (r < 0.20) type = 'high'; // 少し高い段差
        else if (r < 0.32) type = 'spike'; // トゲ罠
        else if (r < 0.42) type = 'ice';   // 滑る床
        else if (r < 0.50) type = 'narrow';// やや狭い足場
    }
    
    let width = 320;
    let dy = -45; // 段差を低め（登りやすく）
    let gap = 0;
    
    switch(type) {
        case 'normal':
            width = Math.random() * 150 + 260; // 広めの足場
            dy = -(Math.random() * 30 + 35);
            break;
        case 'hole':
            width = Math.random() * 150 + 260;
            dy = -(Math.random() * 30 + 35);
            gap = Math.random() * 50 + 30; // 飛び越えやすい隙間
            break;
        case 'high':
            width = Math.random() * 150 + 240;
            dy = -(Math.random() * 40 + 75); // 段差控えめ
            break;
        case 'spike':
            width = Math.random() * 150 + 320; // トゲの周りを広く
            dy = -(Math.random() * 30 + 35);
            break;
        case 'ice':
            width = Math.random() * 150 + 260;
            dy = -(Math.random() * 30 + 35);
            break;
        case 'narrow':
            width = Math.random() * 40 + 120; // 極端に狭すぎないように緩和
            dy = -(Math.random() * 30 + 35);
            break;
    }
    
    let p = {
        x: currentX + gap,
        y: currentY + dy,
        width: width,
        height: 1500,
        isIce: (type === 'ice'),
        visited: false,
        spike: null
    };
    
    // トゲの配置
    if (type === 'spike') {
        p.spike = {
            x: width / 2 - 15,
            width: 30,
            height: 25
        };
    }
    
    platforms.push(p);
    
    currentX = p.x + p.width;
    currentY = p.y;
}

// --- 5. ゲームオーバー（爆散演出） ---
class Particle {
    constructor(x, y, type) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 1100;
        this.vy = -Math.random() * 700 - 250;
        this.angle = Math.random() * Math.PI * 2;
        this.va = (Math.random() - 0.5) * 20;
        this.type = type;
    }
    update(dt) {
        this.vy += GRAVITY * dt;
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.angle += this.va * dt;
    }
    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle);
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#000';
        ctx.fillStyle = '#000';
        ctx.beginPath();
        
        if (this.type === 'head') {
            ctx.arc(0, 0, 10, 0, Math.PI * 2);
            ctx.fill();
        } else if (this.type === 'body') {
            ctx.moveTo(0, -15); ctx.lineTo(0, 15);
            ctx.stroke();
        } else {
            ctx.moveTo(0, -10); ctx.lineTo(0, 10);
            ctx.stroke();
        }
        ctx.restore();
    }
}

function explode() {
    if (state === 'gameover') return;
    
    playSound('explode');
    state = 'gameover';
    gameOverTime = performance.now();
    
    document.getElementById('gameContainer').classList.add('shake');
    
    particles = [
        new Particle(player.x, player.y - 40, 'head'),
        new Particle(player.x, player.y - 20, 'body'),
        new Particle(player.x - 10, player.y - 25, 'arm'),
        new Particle(player.x + 10, player.y - 25, 'arm'),
        new Particle(player.x - 10, player.y - 10, 'leg'),
        new Particle(player.x + 10, player.y - 10, 'leg')
    ];
    
    document.getElementById('resultScore').innerText = score;
    if (score > highScore) {
        highScore = score;
        localStorage.setItem('tobe_bouningen_highscore', highScore);
        document.getElementById('highScoreText').innerText = highScore;
    }
    
    setTimeout(() => {
        document.getElementById('gameOverScreen').classList.remove('opacity-0', 'pointer-events-none');
    }, 500);
}

// --- 6. 更新処理 (Update) ---
function update(dt) {
    if (state === 'playing') {
        let dtScaled = dt * speedMultiplier;
        
        let oldX = player.x;
        let oldY = player.y;
        
        let currentSpeed = BASE_SPEED;
        if (player.onIce) {
            currentSpeed *= 1.4; // 氷床での滑り具合を少し控えめに
        }
        player.x += currentSpeed * dtScaled;
        
        if (player.isJumping) {
            player.vy += GRAVITY * dtScaled;
            player.y += player.vy * dtScaled;
        }
        
        let newX = player.x;
        let newY = player.y;
        
        player.onIce = false;
        let collided = false;
        
        if (platforms.length > 0 && platforms[0].x + platforms[0].width < camera.x - 300) {
            platforms.shift();
        }
        
        while (currentX < camera.x + canvas.width + 1000) {
            generatePlatform();
        }
        
        for (let p of platforms) {
            // 1. 壁ドン判定 (段差側面への衝突)
            if (oldX <= p.x && newX > p.x) {
                let intersectY = oldY + (newY - oldY) * (p.x - oldX) / (newX - oldX);
                // 着地の判定猶予（+12pxに拡大し引っかかりにくく修正）
                if (intersectY > p.y + 12) {
                    explode();
                    collided = true;
                    break;
                }
            }
            
            // 2. 着地判定
            if (player.vy >= 0 && oldY <= p.y && newY >= p.y) {
                let intersectX = oldX + (newX - oldX) * (p.y - oldY) / (newY - oldY);
                if (intersectX >= p.x && intersectX <= p.x + p.width) {
                    player.y = p.y;
                    player.vy = 0;
                    player.isJumping = false;
                    newY = p.y;
                    
                    if (p.isIce) player.onIce = true;
                    
                    if (!p.visited) {
                        p.visited = true;
                        score++;
                        document.getElementById('scoreText').innerText = score;
                        // 加速ペースをマイルド化（0.035 -> 0.018）
                        speedMultiplier = 1.0 + (score * 0.018);
                    }
                }
            }
            
            // 3. トゲ判定
            if (p.spike) {
                let sx = p.x + p.spike.x;
                let sy = p.y;
                let sw = p.spike.width;
                let sh = p.spike.height;
                
                let px = newX;
                let py = newY;
                
                if (px > sx - 8 && px < sx + sw + 8 && 
                    py > sy - sh && py - 35 < sy) {
                    explode();
                    collided = true;
                    break;
                }
            }
        }
        
        // 4. 落下検知
        if (!player.isJumping && !collided) {
            let onPlatform = false;
            for (let p of platforms) {
                if (player.x >= p.x && player.x <= p.x + p.width && Math.abs(player.y - p.y) < 3) {
                    onPlatform = true;
                    break;
                }
            }
            if (!onPlatform) {
                player.isJumping = true;
            }
        }
        
        // 5. 画面下へのミス判定
        if (player.y > camera.y + canvas.height + 200) {
            explode();
        }
        
        // カメラ位置追従
        let targetCamX = player.x - canvas.width * 0.3;
        let targetCamY = player.y - canvas.height * 0.65;
        
        camera.x = targetCamX;
        camera.y += (targetCamY - camera.y) * 0.12;
        
    } else if (state === 'gameover') {
        for (let part of particles) {
            part.update(dt);
        }
    }
}

// --- 7. 描画処理 (Draw) ---
function drawPlayer(ctx, x, y, isJumping, time) {
    ctx.save();
    ctx.translate(x, y);
    
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    const headY = -40;
    const neckY = -30;
    const pelvisY = -15;
    
    let legAngle1, legAngle2, armAngle1, armAngle2;
    
    if (isJumping) {
        legAngle1 = Math.PI / 6;
        legAngle2 = -Math.PI / 10;
        armAngle1 = -Math.PI * 0.8;
        armAngle2 = -Math.PI * 0.7;
    } else {
        const runCycle = time * 0.015 * speedMultiplier;
        legAngle1 = Math.sin(runCycle) * Math.PI / 2.5;
        legAngle2 = -Math.sin(runCycle) * Math.PI / 2.5;
        armAngle1 = -Math.sin(runCycle) * Math.PI / 2.5;
        armAngle2 = Math.sin(runCycle) * Math.PI / 2.5;
    }
    
    // 頭
    ctx.beginPath();
    ctx.arc(0, headY, 10, 0, Math.PI*2);
    ctx.fill();
    
    // 胴体
    ctx.beginPath();
    ctx.moveTo(0, neckY);
    ctx.lineTo(0, pelvisY);
    ctx.stroke();
    
    // 足
    const legLen = 16;
    ctx.beginPath();
    ctx.moveTo(0, pelvisY);
    ctx.lineTo(Math.sin(legAngle1)*legLen, pelvisY + Math.cos(legAngle1)*legLen);
    ctx.moveTo(0, pelvisY);
    ctx.lineTo(Math.sin(legAngle2)*legLen, pelvisY + Math.cos(legAngle2)*legLen);
    ctx.stroke();
    
    // 腕
    const armLen = 14;
    ctx.beginPath();
    ctx.moveTo(0, neckY + 2);
    ctx.lineTo(Math.sin(armAngle1)*armLen, neckY + 2 + Math.cos(armAngle1)*armLen);
    ctx.moveTo(0, neckY + 2);
    ctx.lineTo(Math.sin(armAngle2)*armLen, neckY + 2 + Math.cos(armAngle2)*armLen);
    ctx.stroke();
    
    ctx.restore();
}

function draw() {
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // スピード感のある背景ライン
    ctx.save();
    ctx.strokeStyle = '#e9ecef';
    ctx.lineWidth = 2;
    const bgOffsetX = -(camera.x * 0.2) % 100;
    ctx.beginPath();
    for(let i = -100; i < canvas.width + 100; i += 80) {
        ctx.moveTo(i + bgOffsetX, 0);
        ctx.lineTo(i - 100 + bgOffsetX, canvas.height);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    
    // 足場描画
    for (let p of platforms) {
        if (p.x + p.width < camera.x || p.x > camera.x + canvas.width) continue;
        if (p.y > camera.y + canvas.height) continue;

        ctx.fillStyle = p.isIce ? '#bae6fd' : '#1e293b';
        ctx.fillRect(p.x, p.y, p.width, p.height);
        
        ctx.fillStyle = p.isIce ? '#38bdf8' : '#334155';
        ctx.fillRect(p.x, p.y + 8, p.width, p.height - 8);

        // トゲ
        if (p.spike) {
            let sx = p.x + p.spike.x;
            let sy = p.y;
            ctx.fillStyle = '#ef4444';
            ctx.beginPath();
            const spikes = 3;
            const w = p.spike.width / spikes;
            ctx.moveTo(sx, sy);
            for(let i=0; i<spikes; i++) {
                ctx.lineTo(sx + w * i + w/2, sy - p.spike.height);
                ctx.lineTo(sx + w * (i+1), sy);
            }
            ctx.closePath();
            ctx.fill();
        }
    }
    
    // プレイヤー / パーティクル描画
    if (state === 'playing') {
        drawPlayer(ctx, player.x, player.y, player.isJumping, performance.now());
    } else if (state === 'gameover') {
        for (let part of particles) {
            part.draw(ctx);
        }
    }

    ctx.restore();
}

// --- 8. メインループ ---
let lastTime = performance.now();
function loop(now) {
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    
    if (dt > 0.1) dt = 0.1; 
    
    update(dt);
    draw();
    
    requestAnimationFrame(loop);
}

// --- 9. 入力処理 ---
function action() {
    initAudio();
    
    if (state === 'start') {
        initGame();
    } else if (state === 'playing') {
        if (!player.isJumping) {
            player.isJumping = true;
            player.vy = JUMP_V;
            playSound('jump');
        }
    } else if (state === 'gameover') {
        if (performance.now() - gameOverTime > 400) {
            initGame();
        }
    }
}

window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
        e.preventDefault();
        action();
    }
});

window.addEventListener('touchstart', (e) => {
    if (e.target.tagName !== 'BUTTON') {
        e.preventDefault();
        action();
    }
}, {passive: false});

window.addEventListener('mousedown', (e) => {
    if (e.target.tagName !== 'BUTTON') {
        action();
    }
});

document.getElementById('startBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    initAudio();
    initGame();
});

document.getElementById('retryBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (performance.now() - gameOverTime > 400) {
        initGame();
    }
});

// --- 10. リサイズ設定 ---
function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    if(state === 'start') draw();
}
window.addEventListener('resize', resize);

resize();
requestAnimationFrame(loop);
