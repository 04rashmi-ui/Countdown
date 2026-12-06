/* Countdown shared-space app. Firebase settings are intentionally configurable below. */
"use strict";

const firebaseConfig = {
  apiKey: "AIzaSyA6RyQ1YDC93vQ3d5_4O6lSwPnWS70Vh-o",
  authDomain: "chat-code-123456.firebaseapp.com",
  databaseURL: "https://chat-code-123456-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "chat-code-123456",
  storageBucket: "chat-code-123456.firebasestorage.app",
  messagingSenderId: "658498153575",
  appId: "1:658498153575:web:89b758da6251bf5dadf8c2"
};

const OWNER_UID = "TLAaIwxAF5d9TlQppv2ULk85GXC2";
const VALID_ROOMS = ["friends", "family", "others"];
const $ = (id) => document.getElementById(id);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let currentRoom = null;
let currentPlayer = null;
let ytPlayer = null;
let syncInterval = null;
let currentSong = null;
let currentSongMood = "calm";
let currentSongPace = 1;
let isMusicPlaying = false;
let firebaseReady = false;
let localMessages = [];
let messageListener = null;
let songListener = null;
let reactionListener = null;

const ThemeManager = {
  media: window.matchMedia("(prefers-color-scheme: dark)"),
  getEffectiveTheme() {
    const saved = localStorage.getItem("theme-override");
    return saved === "light" || saved === "dark" ? saved : (this.media.matches ? "dark" : "light");
  },
  apply(theme) {
    document.documentElement.dataset.theme = theme;
    const button = $("theme-toggle-btn");
    if (button) {
      button.textContent = theme === "dark" ? "☀️ Day" : "🌙 Night";
      button.setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
      button.setAttribute("aria-pressed", String(theme === "dark"));
    }
  },
  toggle() {
    const next = this.getEffectiveTheme() === "dark" ? "light" : "dark";
    localStorage.setItem("theme-override", next);
    this.apply(next);
  },
  init() {
    this.apply(this.getEffectiveTheme());
    this.media.addEventListener?.("change", (event) => {
      if (!localStorage.getItem("theme-override")) this.apply(event.matches ? "dark" : "light");
    });
    $("theme-toggle-btn")?.addEventListener("click", () => this.toggle());
  }
};

function setGlitchYear(year) {
  const el = $("glitch");
  if (!el) return;
  el.textContent = String(year);
  el.dataset.text = String(year);
}

function initCountdown() {
  const targetYear = 2027;
  const target = new Date(targetYear, 0, 1, 0, 0, 0, 0).getTime();
  const update = () => {
    const diff = Math.max(0, target - Date.now());
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const minutes = Math.floor((diff % 3600000) / 60000);
    const seconds = Math.floor((diff % 60000) / 1000);
    setGlitchYear(diff === 0 ? targetYear : targetYear - 1);
    $("days").textContent = String(days);
    $("hours").textContent = String(hours).padStart(2, "0");
    $("minutes").textContent = String(minutes).padStart(2, "0");
    $("seconds").textContent = String(seconds).padStart(2, "0");
  };
  update();
  window.setInterval(update, 1000);
}

function showStatus(message, isError = false) {
  const status = $("login-status");
  if (!status) return;
  status.textContent = message;
  status.style.color = isError ? "var(--accent)" : "var(--muted)";
}

function initializeFirebase() {
  const configured = firebaseConfig.apiKey.startsWith("AIza") &&
    !firebaseConfig.apiKey.includes("REPLACE_") &&
    !firebaseConfig.projectId.includes("REPLACE_") &&
    !firebaseConfig.databaseURL.includes("REPLACE_");
  if (!configured || !window.firebase?.initializeApp) return false;
  try {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    window.auth = firebase.auth();
    window.db = firebase.database();
    return true;
  } catch (error) {
    console.error("Firebase initialization failed:", error);
    return false;
  }
}

function getUserHue(identifier) {
  const value = String(identifier || "guest");
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = value.charCodeAt(i) + ((hash << 5) - hash);
  return Math.abs(hash) % 360;
}

function renderMessage(user, text, uid, system = false) {
  const list = $("messages");
  if (!list) return;
  const item = document.createElement("div");
  item.className = system ? "message system-message" : "message";
  if (!system) {
    const name = document.createElement("strong");
    name.textContent = `${user || "Guest"}: `;
    item.style.setProperty("--user-hue", getUserHue(`${user}_${uid || ""}`));
    item.append(name, document.createTextNode(String(text ?? "")));
  } else {
    item.textContent = String(text ?? "");
  }
  list.appendChild(item);
  while (list.children.length > 300) list.firstElementChild.remove();
  list.scrollTop = list.scrollHeight;
}

function systemMessage(message) { renderMessage("System", message, "system", true); }

function stopRoomListeners() {
  if (!firebaseReady || !currentRoom) return;
  const base = `rooms/${currentRoom}`;
  if (messageListener) db.ref(`${base}/messages`).off("child_added", messageListener);
  if (songListener) db.ref(`${base}/song`).off("value", songListener);
  if (reactionListener) db.ref(`${base}/reactions`).off("child_added", reactionListener);
  messageListener = songListener = reactionListener = null;
}

function connectRoom(room) {
  if (!firebaseReady || !window.db || !currentRoom || messageListener) return;
  const messageRef = db.ref(`rooms/${room}/messages`).limitToLast(300);
  messageListener = (snapshot) => {
    const message = snapshot.val();
    if (message && typeof message.text === "string") renderMessage(message.user, message.text, message.uid);
  };
  messageRef.on("child_added", messageListener, (error) => systemMessage(`Chat connection issue: ${error.message}`));

  songListener = (snapshot) => {
    const song = snapshot.val();
    if (song && song.url) playSong(song);
  };
  db.ref(`rooms/${room}/song`).on("value", songListener);

  reactionListener = (snapshot) => {
    const reaction = snapshot.val();
    if (reaction && typeof reaction.emoji === "string") spawnReaction(reaction.emoji, reaction.x);
  };
  db.ref(`rooms/${room}/reactions`).limitToLast(30).on("child_added", reactionListener);
}

function showAppUI(room) {
  $("login-screen").hidden = true;
  $("app").hidden = false;
  $("room-title").textContent = `${room.charAt(0).toUpperCase()}${room.slice(1)} room`;
  $("clear-chat-btn").hidden = auth.currentUser?.uid !== OWNER_UID;
  if ($("messages")) $("messages").replaceChildren();
}

function showLoginUI() {
  $("app").hidden = true;
  $("login-screen").hidden = false;
  $("messages")?.replaceChildren();
}

function friendlyAuthError(error) {
  const messages = {
    "auth/email-already-in-use": "That email already has an account. Try logging in instead.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Choose a password with at least 6 characters.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/user-not-found": "No account was found for that email. Create an account first.",
    "auth/wrong-password": "Email or password is incorrect.",
    "auth/too-many-requests": "Too many attempts. Please wait a little and try again."
  };
  return messages[error?.code] || error?.message || "Something went wrong. Please try again.";
}

function getLoginDetails() {
  return {
    username: $("loginUsername").value.trim().slice(0, 24),
    email: $("loginEmail").value.trim().toLowerCase(),
    password: $("loginPassword").value,
    room: $("roomChoice").value
  };
}

async function registerAccount() {
  if (!firebaseReady) return showStatus("Firebase is not configured. Please contact the site owner.", true);
  const { username, email, password } = getLoginDetails();
  if (!username || !email || !password) return showStatus("Enter your display name, email and password first.", true);
  if (password.length < 6) return showStatus("Your account password must be at least 6 characters.", true);
  try {
    showStatus("Creating your account…");
    const credential = await auth.createUserWithEmailAndPassword(email, password);
    await credential.user.updateProfile({ displayName: username });
    localStorage.setItem("username", username);
    showStatus("Account created! Now ask the room owner to approve your UID.");
    $("loginPassword").value = "";
    $("loginPassword").placeholder = "Account created — sign in again when approved";
    await auth.signOut();
  } catch (error) {
    showStatus(friendlyAuthError(error), true);
  }
}

async function login(event) {
  event?.preventDefault();
  if (!firebaseReady) return showStatus("Firebase is not available. Please try again later.", true);
  const { username, email, password, room } = getLoginDetails();
  if (!username || !email || !password || !VALID_ROOMS.includes(room)) return showStatus("Please complete all fields and choose a room.", true);
  try {
    showStatus("Signing in…");
    const credential = await auth.signInWithEmailAndPassword(email, password);
    const user = credential.user;
    const membership = await db.ref(`roomMembers/${room}/${user.uid}`).once("value");
    const isOwner = user.uid === OWNER_UID;
    if (!isOwner && membership.val() !== true) {
      await auth.signOut();
      return showStatus("Your account is not approved for this room yet. Ask the room owner to add your UID.", true);
    }
    localStorage.setItem("username", username || user.displayName || "Member");
    currentRoom = room;
    showAppUI(room);
    connectRoom(room);
    systemMessage(`Welcome ${localStorage.getItem("username")}! You're connected to ${room}.`);
    showStatus("");
  } catch (error) {
    showStatus(friendlyAuthError(error), true);
  }
}

async function leaveRoom() {
  stopRoomListeners();
  currentRoom = null;
  currentSong = null;
  stopPlayerSync();
  if (ytPlayer?.destroy) { try { ytPlayer.destroy(); } catch {} }
  ytPlayer = null;
  currentPlayer = null;
  isMusicPlaying = false;
  $("player-container").innerHTML = '<div class="player-empty"><span>♫</span><p>Your room soundtrack will appear here.</p></div>';
  await auth.signOut();
  showLoginUI();
}

async function sendMessage(event) {
  event?.preventDefault();
  if (!currentRoom) return;
  const input = $("messageInput");
  const text = input.value.trim();
  if (!text) return;
  if (!auth?.currentUser) return systemMessage("Please sign in again.");
  const message = { uid: auth.currentUser.uid, user: localStorage.getItem("username") || auth.currentUser.displayName || "Member", text, time: Date.now() };
  input.value = "";
  try { await db.ref(`rooms/${currentRoom}/messages`).push(message); }
  catch { systemMessage("Message could not be sent. Check your room access and connection."); }
}

async function clearChat() {
  if (!currentRoom || auth?.currentUser?.uid !== OWNER_UID) return systemMessage("Only the room owner can clear the shared chat.");
  if (!window.confirm(`Clear all messages in the ${currentRoom} room?`)) return;
  if (firebaseReady && auth?.currentUser) {
    try { await db.ref(`rooms/${currentRoom}/messages`).remove(); }
    catch (error) { systemMessage("Could not clear cloud messages. Check database permissions."); return; }
  }
  $("messages").replaceChildren();
}

function spawnReaction(emoji, xRatio = Math.random()) {
  const layer = $("reaction-layer");
  if (!layer || prefersReducedMotion) return;
  const node = document.createElement("span");
  node.className = "floating";
  node.textContent = emoji;
  node.style.left = `${Math.max(20, Math.min(window.innerWidth - 55, window.innerWidth * Number(xRatio || Math.random())))}px`;
  layer.appendChild(node);
  window.setTimeout(() => node.remove(), 3800);
}

async function react(emoji) {
  if (!currentRoom) return;
  const x = Math.random();
  if (!auth?.currentUser) return;
  try { await db.ref(`rooms/${currentRoom}/reactions`).push({ uid: auth.currentUser.uid, emoji, x, time: Date.now() }); }
  catch { systemMessage("Reaction could not be sent. Check your room access."); }
}

function parseSongSource(raw) {
  const url = new URL(raw);
  const host = url.hostname.replace(/^www\./, "");
  const youtube = host === "youtu.be" ? url.pathname.slice(1) :
    ["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host) ?
      (url.searchParams.get("v") || url.pathname.match(/\/(?:embed|shorts|live)\/([^/?]+)/)?.[1]) : null;
  if (youtube && /^[\w-]{11}$/.test(youtube)) return { type: "youtube", id: youtube, url: url.href };
  if (host === "open.spotify.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    const offset = parts[0]?.startsWith("intl-") ? 1 : 0;
    const kind = parts[offset], id = parts[offset + 1];
    if (["track", "album", "playlist", "episode"].includes(kind) && /^[A-Za-z0-9]+$/.test(id || "")) return { type: "spotify", kind, id, url: url.href };
  }
  if (url.protocol === "https:" || url.protocol === "http:") return { type: "audio", url: url.href };
  throw new Error("Please enter a valid YouTube, Spotify or direct audio URL.");
}

function updateSongVibe(url) {
  const lower = url.toLowerCase();
  if (/lofi|chill|sleep|rain/.test(lower)) { currentSongMood = "calm"; currentSongPace = .75; }
  else if (/phonk|drift|remix|bass/.test(lower)) { currentSongMood = "energetic"; currentSongPace = 1.65; }
  else { currentSongMood = "warm"; currentSongPace = 1.15; }
}

async function startSong(event) {
  event?.preventDefault();
  if (!currentRoom) return;
  let parsed;
  try { parsed = parseSongSource($("songUrl").value.trim()); }
  catch (error) { systemMessage(error.message); return; }
  const song = { ...parsed, startTime: Date.now(), pauseTime: 0, paused: false };
  if (firebaseReady && auth?.currentUser) {
    try { await db.ref(`rooms/${currentRoom}/song`).set(song); }
    catch { systemMessage("Could not sync the song. Check database permissions."); }
  } else systemMessage("Please sign in to share music.");
}

function stopPlayerSync() {
  if (syncInterval) window.clearInterval(syncInterval);
  syncInterval = null;
}

function pauseSong() {
  if (!currentRoom || !currentSong) return;
  const elapsed = currentPlayer?.getCurrentTime ? Math.floor(currentPlayer.getCurrentTime()) :
    currentPlayer && typeof currentPlayer.currentTime === "number" ? Math.floor(currentPlayer.currentTime) :
      Math.floor((Date.now() - currentSong.startTime) / 1000);
  if (firebaseReady && auth?.currentUser) {
    db.ref(`rooms/${currentRoom}/song`).update({ paused: true, pauseTime: elapsed })
      .catch(() => systemMessage("Could not pause the shared track."));
  }
}

function resumeSong() {
  if (!currentRoom || !currentSong) return;
  if (firebaseReady && auth?.currentUser) {
    db.ref(`rooms/${currentRoom}/song`).once("value").then((snapshot) => {
      const song = snapshot.val();
      if (song?.paused) return db.ref(`rooms/${currentRoom}/song`).update({ paused: false, startTime: Date.now() - (song.pauseTime || 0) * 1000 });
    }).catch(() => systemMessage("Could not resume the shared track."));
  } else systemMessage("Please sign in again to control shared music.");
}

function playSong(song) {
  const container = $("player-container");
  if (!container || !song?.url) return;
  if (currentSong && currentSong.url === song.url && currentSong.startTime === song.startTime && currentSong.paused === song.paused) return;
  stopPlayerSync();
  currentSong = song;
  updateSongVibe(song.url);
  if (ytPlayer?.destroy) { try { ytPlayer.destroy(); } catch {} }
  ytPlayer = null; currentPlayer = null;
  container.replaceChildren();
  const elapsed = Math.max(0, Math.floor((Date.now() - (song.startTime || Date.now())) / 1000));
  if (song.paused) { isMusicPlaying = false; return; }

  if (song.type === "youtube") {
    const card = document.createElement("div"); card.className = "youtube-frame";
    const mount = document.createElement("div"); mount.id = "yt-player"; card.appendChild(mount); container.appendChild(card);
    const createPlayer = () => {
      if (!window.YT?.Player || !$("yt-player")) return;
      ytPlayer = new YT.Player("yt-player", { width: "100%", height: "190", videoId: song.id,
        playerVars: { autoplay: 1, start: elapsed, controls: 1, rel: 0, playsinline: 1 },
        events: {
          onReady: (event) => { event.target.seekTo(Math.max(0, (Date.now() - song.startTime) / 1000), true); event.target.playVideo(); currentPlayer = event.target;
            syncInterval = window.setInterval(() => { if (ytPlayer?.getPlayerState?.() !== 1) return; const expected = (Date.now() - song.startTime) / 1000; if (Math.abs(expected - ytPlayer.getCurrentTime()) > 2) ytPlayer.seekTo(expected, true); }, 5000);
          },
          onStateChange: (event) => { isMusicPlaying = event.data === 1; },
          onError: () => { isMusicPlaying = false; systemMessage("This YouTube video cannot be embedded. Try another link."); }
        }
      });
    };
    if (window.YT?.Player) createPlayer();
    else { window.onYouTubeIframeAPIReady = createPlayer; systemMessage("Loading YouTube player…"); }
    return;
  }
  if (song.type === "spotify") {
    const frame = document.createElement("iframe");
    frame.title = "Spotify player"; frame.loading = "lazy"; frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
    frame.src = `https://open.spotify.com/embed/${encodeURIComponent(song.kind)}/${encodeURIComponent(song.id)}?utm_source=generator&theme=${document.documentElement.dataset.theme === "dark" ? 0 : 1}`;
    frame.width = "100%"; frame.height = "152"; container.appendChild(frame); currentPlayer = frame; isMusicPlaying = false; return;
  }
  const audio = document.createElement("audio");
  audio.controls = true; audio.preload = "metadata"; audio.src = song.url;
  audio.addEventListener("loadedmetadata", () => { if (Number.isFinite(audio.duration) && elapsed < audio.duration) audio.currentTime = elapsed; audio.play().catch(() => systemMessage("Press play on the audio player to start playback.")); });
  audio.addEventListener("play", () => { isMusicPlaying = true; });
  audio.addEventListener("pause", () => { isMusicPlaying = false; });
  audio.addEventListener("error", () => systemMessage("The audio URL could not be played. Use a direct audio file or stream URL."));
  container.appendChild(audio); currentPlayer = audio;
  syncInterval = window.setInterval(() => { if (audio.paused || !Number.isFinite(audio.duration)) return; const expected = (Date.now() - song.startTime) / 1000; if (Math.abs(expected - audio.currentTime) > 2 && expected < audio.duration) audio.currentTime = expected; }, 5000);
}

function initCanvas() {
  const canvas = $("bgCanvas");
  if (!canvas || prefersReducedMotion) return;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;
  let width = 0, height = 0, phase = 0, amplitude = 3.5, energy = .2, frame = 0;
  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth; height = window.innerHeight;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  resize(); window.addEventListener("resize", resize, { passive: true });
  const draw = () => {
    frame = requestAnimationFrame(draw);
    if (document.hidden) return;
    ctx.clearRect(0, 0, width, height);
    const dark = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const pace = isMusicPlaying ? currentSongPace : .45;
    const targetAmp = isMusicPlaying ? (currentSongMood === "energetic" ? 12 : 8) : 3.5;
    const targetEnergy = isMusicPlaying ? (currentSongMood === "energetic" ? 1 : .7) : .2;
    phase += .012 * pace; amplitude += (targetAmp - amplitude) * .035; energy += (targetEnergy - energy) * .04;
    const cx = width / 2, cy = height * .49 + Math.sin(phase) * (isMusicPlaying ? 10 : 3);
    const radius = Math.min(width, height) * (width < 600 ? .22 : .19);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip();
    const gradient = ctx.createRadialGradient(cx, cy, radius * .1, cx, cy, radius);
    gradient.addColorStop(0, dark ? "rgba(220,38,38,.09)" : "rgba(255,255,255,.22)");
    gradient.addColorStop(1, dark ? "rgba(239,68,68,.12)" : "rgba(220,38,38,.08)");
    ctx.fillStyle = gradient; ctx.fillRect(cx-radius, cy-radius, radius*2, radius*2);
    for (let layer = 0; layer < 3; layer++) {
      const base = cy + radius * (.28 + layer * .1 - energy * .12);
      ctx.beginPath(); ctx.moveTo(cx-radius, cy+radius);
      for (let x = cx-radius; x <= cx+radius; x += 5) {
        const y = base + Math.sin(x*.025 + phase*(layer%2 ? -1.2 : 1.1) + layer)* (8+energy*17) + Math.cos(x*.06-phase)* (4+energy*8);
        ctx.lineTo(x,y);
      }
      ctx.lineTo(cx+radius,cy+radius); ctx.closePath();
      ctx.fillStyle = layer === 1 ? (dark ? "rgba(239,68,68,.28)" : "rgba(220,38,38,.17)") : (dark ? "rgba(153,27,27,.22)" : "rgba(248,113,113,.12)"); ctx.fill();
    }
    ctx.restore();
    for (let i = 0; i < 5; i++) {
      const r = radius + (i-2)*3 + Math.sin(phase*1.5+i)*amplitude*.18;
      ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2);
      ctx.strokeStyle = dark ? `rgba(248,113,113,${.25-i*.025})` : `rgba(220,38,38,${.18-i*.02})`;
      ctx.lineWidth = i===0 ? 1.8 : 1; ctx.stroke();
    }
  };
  draw();
  window.addEventListener("pagehide", () => cancelAnimationFrame(frame), { once: true });
}

function init() {
  ThemeManager.init();
  initCountdown();
  firebaseReady = initializeFirebase();
  $("login-form").addEventListener("submit", login);
  $("register-btn").addEventListener("click", registerAccount);
  $("leave-room-btn").addEventListener("click", leaveRoom);
  $("message-form").addEventListener("submit", sendMessage);
  $("song-form").addEventListener("submit", startSong);
  $("clear-chat-btn").addEventListener("click", clearChat);
  $("pause-song-btn").addEventListener("click", pauseSong);
  $("resume-song-btn").addEventListener("click", resumeSong);
  $("reactions").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-emoji]");
    if (button) react(button.dataset.emoji);
  });
  if (!firebaseReady) showStatus("Firebase could not be initialized. Check the Firebase configuration.", true);
  initCanvas();
  window.addEventListener("beforeunload", stopRoomListeners);
}

document.addEventListener("DOMContentLoaded", init, { once: true });
