import React from "react";
import { View, Text, Image, TouchableOpacity, Linking, StyleSheet } from "react-native";
import Icon from "react-native-vector-icons/Ionicons";
import theme from "@/modules/theme";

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

export default function LocationBubble({ location, senderName, mine }) {
  const { lat, lng } = location;
  const { left, top, tiles } = tilesFor(lat, lng);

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
        <View style={styles.pin} pointerEvents="none">
          <Icon name="location" size={32} color="#E5484D" />
        </View>
        <Text style={styles.attribution}>© OpenStreetMap</Text>
      </View>
      <View style={styles.footer}>
        <Icon name="navigate-circle-outline" size={18} color={theme.colors.primary} />
        <View style={styles.footerTextBox}>
          <Text style={styles.title}>위치 공유</Text>
          <Text style={styles.subtitle}>탭해서 지도에서 보기</Text>
        </View>
      </View>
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
  footerTextBox: { marginLeft: 8 },
  title: { fontSize: 14, fontWeight: "600", color: theme.colors.text },
  subtitle: { fontSize: 12, color: theme.colors.textMuted, marginTop: 1 },
});
