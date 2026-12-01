import React from "react";
import { View, Text, Image, TouchableOpacity, Linking, StyleSheet } from "react-native";
import Icon from "react-native-vector-icons/Ionicons";
import theme from "@/modules/theme";
import { LIVE_STALE_MS } from "@/modules/liveLocationShare";

// 위치 메시지 content({"lat":..,"lng":..})를 좌표로 바꾼다. 형식이 틀리면 null.
export const parseLocation = (content) => {
  try {
    const v = typeof content === "string" ? JSON.parse(content) : content;
    const lat = Number(v?.lat);
    const lng = Number(v?.lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  } catch {
    return null;
  }
};

// 실시간 위치 메시지 content({"lat","lng","at","until","ended"})를 읽는다. 형식이 틀리면 null.
export const parseLiveLocation = (content) => {
  const location = parseLocation(content);
  if (!location) return null;
  try {
    const v = typeof content === "string" ? JSON.parse(content) : content;
    return { ...location, at: Number(v.at) || 0, until: Number(v.until) || 0, ended: !!v.ended };
  } catch {
    return null;
  }
};

// 공유가 아직 살아 있는지 (중지하지 않았고, 시간이 남았고, 최근에 갱신됐는지)
export const isLiveActive = (live, staleMs, now = Date.now()) =>
  !!live && !live.ended && now < live.until && now - live.at < staleMs;

const minutesText = (ms) => {
  // 반올림: 서버·기기 시계가 몇 초 어긋나도 시작하자마자 '16분 남음'처럼 보이지 않게
  const m = Math.max(1, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ""}` : `${m}분`;
};

const agoText = (ms) => (ms < 60000 ? "방금" : `${Math.floor(ms / 60000)}분 전`);

const MAP_W = 240;
const MAP_H = 140;
const ZOOM = 16;
const TILE = 256;

// 지도 미리보기: 좌표가 가운데 오도록 OpenStreetMap 타일 2x2 를 깔아 둔다.
// (점이 2x2 블록 안에서 가장자리로부터 최소 128px 떨어지게 골라서, 240x140 창에 빈 곳이 안 생긴다)
const tilesFor = (lat, lng) => {
  const n = 2 ** ZOOM;
  const latRad = (lat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tx0 = x - Math.floor(x) < 0.5 ? Math.floor(x) - 1 : Math.floor(x);
  const ty0 = y - Math.floor(y) < 0.5 ? Math.floor(y) - 1 : Math.floor(y);
  const left = MAP_W / 2 - (x - tx0) * TILE;
  const top = MAP_H / 2 - (y - ty0) * TILE;
  const tiles = [];
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const tx = (((tx0 + dx) % n) + n) % n;
      tiles.push({
        key: `${dx}-${dy}`,
        uri: `https://tile.openstreetmap.org/${ZOOM}/${tx}/${ty0 + dy}.png`,
        left: dx * TILE,
        top: dy * TILE,
      });
    }
  }
  return { left, top, tiles };
};

/**
 * 위치 카드. live 를 주면 실시간 위치 카드가 된다.
 *  live = { at, until, ended }  /  onStop: 내 공유일 때 '공유 중지' 버튼
 */
export default function LocationBubble({ location, senderName, mine, live, onStop }) {
  const { lat, lng } = location;
  const { left, top, tiles } = tilesFor(lat, lng);

  // 남은 시간·마지막 갱신 문구가 흘러가도록 공유 중에는 15초마다 다시 그린다
  const [now, setNow] = React.useState(Date.now());
  const ticking = !!live && !live.ended && now < live.until;
  if (live) live = { ...live, active: isLiveActive(live, LIVE_STALE_MS, now) };
  React.useEffect(() => {
    if (!ticking) return undefined;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [ticking]);

  let title = "위치 공유";
  let subtitle = "탭해서 지도에서 보기";
  if (live) {
    if (live.active) {
      title = "실시간 위치 공유 중";
      subtitle = `${minutesText(live.until - now)} 남음 · ${agoText(Math.max(0, now - live.at))} 갱신`;
    } else {
      title = "실시간 위치 공유 종료";
      subtitle = "마지막 위치 · 탭해서 지도에서 보기";
    }
  }

  const openMap = () => {
    const label = encodeURIComponent(`${senderName || "공유한"} 위치`);
    Linking.openURL(`https://map.kakao.com/link/map/${label},${lat},${lng}`).catch(() => {});
  };

  return (
    <TouchableOpacity
      style={[styles.card, mine ? styles.cardMine : styles.cardOther]}
      onPress={openMap}
      activeOpacity={0.85}
      accessibilityRole="link"
      accessibilityLabel="공유된 위치 지도에서 보기"
    >
      <View style={styles.map}>
        <View style={{ position: "absolute", left, top, width: TILE * 2, height: TILE * 2 }}>
          {tiles.map((t) => (
            <Image
              key={t.key}
              source={{ uri: t.uri }}
              style={{ position: "absolute", left: t.left, top: t.top, width: TILE, height: TILE }}
            />
          ))}
        </View>
        {live && !live.active && <View style={styles.endedShade} pointerEvents="none" />}
        <View style={styles.pin} pointerEvents="none">
          <Icon name="location" size={32} color={live && !live.active ? "#8A9096" : "#E5484D"} />
        </View>
        {live?.active && (
          <View style={styles.liveBadge} pointerEvents="none">
            <View style={styles.liveDot} />
            <Text style={styles.liveBadgeText}>LIVE</Text>
          </View>
        )}
        <Text style={styles.attribution}>© OpenStreetMap</Text>
      </View>
      <View style={styles.footer}>
        <Icon
          name={live ? "radio-outline" : "navigate-circle-outline"}
          size={18}
          color={live && !live.active ? theme.colors.textMuted : theme.colors.primary}
        />
        <View style={styles.footerTextBox}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
      </View>
      {live?.active && onStop && (
        <TouchableOpacity
          style={styles.stopButton}
          onPress={onStop}
          accessibilityRole="button"
          accessibilityLabel="실시간 위치 공유 중지"
        >
          <Text style={styles.stopText}>공유 중지</Text>
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    width: MAP_W,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  cardMine: { borderTopRightRadius: 6 },
  cardOther: { borderTopLeftRadius: 6 },
  map: {
    width: MAP_W,
    height: MAP_H,
    overflow: "hidden",
    backgroundColor: "#E8ECEF",
  },
  pin: {
    position: "absolute",
    left: MAP_W / 2 - 16,
    top: MAP_H / 2 - 32,
  },
  attribution: {
    position: "absolute",
    right: 4,
    bottom: 2,
    fontSize: 9,
    color: "#555",
    backgroundColor: "rgba(255,255,255,0.7)",
    paddingHorizontal: 3,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  footerTextBox: { marginLeft: 8, flex: 1 },
  endedShade: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  liveBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#E5484D",
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#fff", marginRight: 4 },
  liveBadgeText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  stopButton: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingVertical: 9,
    alignItems: "center",
  },
  stopText: { fontSize: 14, fontWeight: "600", color: "#E5484D" },
  title: { fontSize: 14, fontWeight: "600", color: theme.colors.text },
  subtitle: { fontSize: 12, color: theme.colors.textMuted, marginTop: 1 },
});
