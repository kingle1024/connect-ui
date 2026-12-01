// 실시간 위치 공유 (내가 공유하는 쪽).
// 채팅방 화면을 벗어나도 공유가 이어지도록 화면 밖(모듈)에서 위치를 추적하고 REST 로 서버에 보낸다.
// 서버는 받은 위치로 LIVE_LOCATION 메시지를 고쳐 쓰고 방에 다시 뿌린다.
// 한 번에 한 방에서만 공유한다 (다른 방에서 새로 시작하면 이전 공유는 끝낸다).
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Location from "expo-location";

const API_BASE_URL = Constants.expoConfig?.extra?.API_BASE_URL || "";

const MIN_SEND_INTERVAL_MS = 5000; // 위치가 자주 바뀌어도 5초에 한 번만 보낸다
const HEARTBEAT_MS = 30000; // 가만히 있어도 30초마다 보내서 '공유가 살아 있음'을 알린다
// 이보다 오래 갱신이 없으면 공유하던 기기가 꺼졌거나 앱을 닫은 것으로 본다
export const LIVE_STALE_MS = 2 * 60 * 1000;

let state = null; // { messageId, roomId, sender, until, watcher, heartbeat, endTimer, last, lastSentAt }
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn(getLiveShare()));

export const getLiveShare = () =>
  state ? { messageId: state.messageId, roomId: state.roomId, until: state.until } : null;

export const subscribeLiveShare = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const round = (v) => Math.round(v * 1e6) / 1e6;
const coordsOf = (pos) => ({ lat: round(pos.coords.latitude), lng: round(pos.coords.longitude) });

// 위치 추적 시작. { remove() } 를 돌려준다.
// 웹에서는 expo-location 의 watchPositionAsync 를 쓰지 않는다: 브라우저 watch id 로 이벤트를 보내서
// 등록한 콜백(expo 쪽 id)이 불리지 않고, remove() 도 브라우저 watch 를 끄지 않는다.
const watchPosition = async (onPosition) => {
  if (Platform.OS === "web") {
    const id = navigator.geolocation.watchPosition(onPosition, (e) => console.warn("위치 추적 오류", e), {
      enableHighAccuracy: true,
      maximumAge: MIN_SEND_INTERVAL_MS,
    });
    return { remove: () => navigator.geolocation.clearWatch(id) };
  }
  return Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, timeInterval: MIN_SEND_INTERVAL_MS, distanceInterval: 5 },
    onPosition
  );
};

const putUpdate =(messageId, body) =>
  fetch(`${API_BASE_URL}/api/chat/live-location/${messageId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

// 위치 추적·타이머만 정리한다 (서버에는 알리지 않음)
const teardown = () => {
  if (!state) return;
  state.watcher?.remove?.();
  clearInterval(state.heartbeat);
  clearTimeout(state.endTimer);
  state = null;
  emit();
};

const send = async (force = false) => {
  const s = state;
  if (!s || !s.last) return;
  const now = Date.now();
  if (!force && now - s.lastSentAt < MIN_SEND_INTERVAL_MS) return;
  s.lastSentAt = now;
  try {
    const res = await putUpdate(s.messageId, { sender: s.sender, ...s.last });
    // 서버가 이미 끝났다고(410) 하거나 내 공유가 아니면(403/404) 추적을 멈춘다
    if ([403, 404, 410].includes(res.status) && state === s) teardown();
  } catch (e) {
    console.warn("실시간 위치 전송 실패", e);
  }
};

/** 위치 권한을 받고 현재 위치로 공유를 시작한다. 실패하면 Error(message 는 사용자에게 보여줄 문구). */
export const startLiveShare = async ({ roomId, sender, minutes }) => {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") {
    throw new Error("위치를 공유하려면 브라우저(기기) 설정에서 위치 접근을 허용해 주세요.");
  }
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const first = coordsOf(pos);

  if (state) await stopLiveShare(); // 다른 공유가 있으면 먼저 끝낸다

  const res = await fetch(`${API_BASE_URL}/api/chat/rooms/${encodeURIComponent(roomId)}/live-location`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sender, minutes, ...first }),
  });
  if (!res.ok) throw new Error("실시간 위치 공유를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.");
  const message = await res.json();
  let until = Date.now() + minutes * 60000;
  try {
    until = JSON.parse(message.content).until || until;
  } catch {}

  const s = {
    messageId: message.id,
    roomId,
    sender,
    until,
    last: first,
    lastSentAt: Date.now(),
    watcher: null,
    heartbeat: null,
    endTimer: null,
  };
  state = s;
  s.heartbeat = setInterval(() => send(true), HEARTBEAT_MS);
  s.endTimer = setTimeout(() => state === s && teardown(), Math.max(0, until - Date.now()));
  emit();

  const onPosition = (p) => {
    if (state !== s) return;
    s.last = coordsOf(p);
    send();
  };
  try {
    const watcher = await watchPosition(onPosition);
    if (state === s) s.watcher = watcher;
    else watcher.remove();
  } catch (e) {
    // 추적을 못 해도 30초마다 처음 위치는 보낸다
    console.warn("위치 추적 시작 실패", e);
  }
  return message;
};

/** 내 공유를 끝낸다. messageId 를 주면 (앱을 다시 켜서 추적이 끊긴) 예전 공유를 끝낸다. */
export const stopLiveShare = async ({ messageId, sender } = {}) => {
  const s = state;
  const id = messageId ?? s?.messageId;
  const who = sender ?? s?.sender;
  if (s && (!messageId || String(messageId) === String(s.messageId))) teardown();
  if (!id || !who) return;
  try {
    await putUpdate(id, { sender: who, ended: true });
  } catch (e) {
    console.warn("실시간 위치 공유 종료 실패", e);
  }
};
