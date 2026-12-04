const API_BASE = window.APP_CONFIG.API_BASE;
const WS_BASE = API_BASE.replace(/^http/, 'ws');

let ws = null;
let currentPin = null;
let currentSessionId = null;
let currentPlayerId = null;
let activeQuestion = null;
let questionStartPerf = 0;

const quizSelect = document.getElementById('quizSelect');
const createSessionBtn = document.getElementById('createSessionBtn');
const nextQuestionBtn = document.getElementById('nextQuestionBtn');
const hostInfo = document.getElementById('hostInfo');
const leaderboardList = document.getElementById('leaderboardList');

const joinPin = document.getElementById('joinPin');
const joinNick = document.getElementById('joinNick');
const joinBtn = document.getElementById('joinBtn');
const playerStatus = document.getElementById('playerStatus');
const questionArea = document.getElementById('questionArea');
const qPrompt = document.getElementById('qPrompt');
const choicesGrid = document.getElementById('choicesGrid');
const answerFeedback = document.getElementById('answerFeedback');

function connectSocket(pin) {
  if (ws) ws.close();
  ws = new WebSocket(`${WS_BASE}/?pin=${encodeURIComponent(pin)}`);
  ws.onmessage = async (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'PLAYER_JOINED') {
      await refreshLeaderboard(pin);
    } else if (msg.type === 'QUESTION_STARTED') {
      activeQuestion = msg.question;
      questionStartPerf = performance.now();
      renderQuestion(msg.question, msg.choices);
    } else if (msg.type === 'GAME_FINISHED') {
      questionArea.classList.add('hidden');
      playerStatus.textContent = 'Game finished! Check the final leaderboard.';
      await refreshLeaderboard(pin);
    }
  };
}

function renderQuestion(question, choices) {
  questionArea.classList.remove('hidden');
  answerFeedback.textContent = '';
  qPrompt.textContent = `Q${question.position}: ${question.prompt}`;
  choicesGrid.innerHTML = '';

  choices.forEach((choice) => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn';
    btn.textContent = choice.label;
    btn.onclick = () => submitAnswer(choice.choice_id, btn);
    choicesGrid.appendChild(btn);
  });
}

async function submitAnswer(choiceId, clickedBtn) {
  if (!currentSessionId || !currentPlayerId || !activeQuestion) return;
  const buttons = choicesGrid.querySelectorAll('button');
  buttons.forEach((b) => (b.disabled = true));
  clickedBtn.style.outline = '2px solid #38bdf8';

  const responseMs = Math.round(performance.now() - questionStartPerf);
  const res = await fetch(`${API_BASE}/api/answers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: currentSessionId,
      playerId: currentPlayerId,
      questionId: activeQuestion.question_id,
      choiceId,
      responseMs
    })
  });
  const data = await res.json();
  if (!res.ok) {
    answerFeedback.textContent = data.error || 'Could not submit answer';
    return;
  }
  answerFeedback.textContent = data.isCorrect
    ? `Correct! +${data.pointsAwarded} pts (Total: ${data.newScore}, Streak: ${data.newStreak})`
    : `Incorrect (0 pts). Total: ${data.newScore}`;
  await refreshLeaderboard(currentPin);
}

async function refreshLeaderboard(pin) {
  if (!pin) return;
  const res = await fetch(`${API_BASE}/api/sessions/${encodeURIComponent(pin)}/leaderboard`);
  if (!res.ok) return;
  const rows = await res.json();
  leaderboardList.innerHTML = rows
    .map((r) => {
      const delta = r.rank_delta > 0 ? `(+${r.rank_delta})` : r.rank_delta < 0 ? `(${r.rank_delta})` : '';
      return `<li>#${r.current_rank} ${r.nickname} ${delta} — <strong>${r.score}</strong> pts (${r.accuracy_pct}% acc)</li>`;
    })
    .join('');
}

async function loadQuizzes() {
  const res = await fetch(`${API_BASE}/api/quizzes`);
  const quizzes = await res.json();
  quizSelect.innerHTML = quizzes
    .map((q) => `<option value="${q.quiz_id}">${q.title} (${q.question_count} Qs)</option>`)
    .join('');
}

createSessionBtn.onclick = async () => {
  const res = await fetch(`${API_BASE}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quizId: Number(quizSelect.value) })
  });
  const s = await res.json();
  currentPin = s.pin_code;
  currentSessionId = s.session_id;
  joinPin.value = currentPin;
  hostInfo.textContent = `Session #${s.session_id} | PIN: ${s.pin_code} | Status: ${s.status}`;
  nextQuestionBtn.disabled = false;
  connectSocket(currentPin);
  await refreshLeaderboard(currentPin);
};

nextQuestionBtn.onclick = async () => {
  if (!currentPin) return;
  const res = await fetch(`${API_BASE}/api/sessions/${encodeURIComponent(currentPin)}/next-question`, {
    method: 'POST'
  });
  const data = await res.json();
  if (data.finished) {
    hostInfo.textContent = `PIN ${currentPin} | Status: FINISHED`;
    nextQuestionBtn.disabled = true;
  } else {
    hostInfo.textContent = `PIN ${currentPin} | Active Q${data.question.position}: ${data.question.prompt}`;
  }
  await refreshLeaderboard(currentPin);
};

joinBtn.onclick = async () => {
  const pin = joinPin.value.trim();
  const nickname = joinNick.value.trim();
  const res = await fetch(`${API_BASE}/api/sessions/${encodeURIComponent(pin)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname })
  });
  const data = await res.json();
  if (!res.ok) {
    playerStatus.textContent = data.error || 'Join failed';
    return;
  }
  currentPin = pin;
  currentSessionId = data.session_id;
  currentPlayerId = data.player_id;
  playerStatus.textContent = `Joined PIN ${pin} as ${data.nickname} (ID #${data.player_id})`;
  connectSocket(pin);
  await refreshLeaderboard(pin);
};

loadQuizzes();