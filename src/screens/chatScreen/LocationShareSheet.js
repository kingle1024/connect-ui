import React from "react";
import { Modal, View, Text, TouchableOpacity, Pressable, StyleSheet } from "react-native";
import Icon from "react-native-vector-icons/Ionicons";
import theme from "@/modules/theme";

// 📍 버튼을 누르면 아래에서 올라오는 위치 공유 선택 창
// (웹의 Alert 는 버튼을 한 줄로 늘어놓아 3개 이상이면 글자가 잘린다)
export default function LocationShareSheet({ visible, sharingHere, sharingElsewhere, onClose, onSendOnce, onStartLive, onStopLive }) {
  const pick = (fn) => () => {
    onClose();
    fn();
  };

  const Option = ({ icon, title, desc, onPress, danger }) => (
    <TouchableOpacity style={styles.option} onPress={onPress} accessibilityRole="button" accessibilityLabel={title}>
      <Icon name={icon} size={22} color={danger ? "#E5484D" : theme.colors.primary} />
      <View style={styles.optionText}>
        <Text style={[styles.optionTitle, danger && { color: "#E5484D" }]}>{title}</Text>
        {!!desc && <Text style={styles.optionDesc}>{desc}</Text>}
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="닫기">
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.heading}>위치 공유</Text>
          <Option
            icon="location-outline"
            title="현재 위치 보내기"
            desc="지금 있는 곳을 한 번 보내요"
            onPress={pick(onSendOnce)}
          />
          {sharingHere ? (
            <Option
              icon="stop-circle-outline"
              title="실시간 위치 공유 중지"
              desc="이 대화방에 공유 중인 위치를 멈춰요"
              onPress={pick(onStopLive)}
              danger
            />
          ) : (
            <>
              <Option
                icon="radio-outline"
                title="실시간 위치 공유 · 15분"
                desc={sharingElsewhere ? "다른 대화방의 실시간 공유는 끝나요" : "움직이는 위치를 15분 동안 보여 줘요"}
                onPress={pick(() => onStartLive(15))}
              />
              <Option
                icon="radio-outline"
                title="실시간 위치 공유 · 1시간"
                desc={sharingElsewhere ? "다른 대화방의 실시간 공유는 끝나요" : "움직이는 위치를 1시간 동안 보여 줘요"}
                onPress={pick(() => onStartLive(60))}
              />
            </>
          )}
          <TouchableOpacity style={styles.cancel} onPress={onClose} accessibilityRole="button">
            <Text style={styles.cancelText}>취소</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  sheet: {
    width: "100%",
    maxWidth: 480,
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingTop: 16,
    paddingBottom: 12,
    paddingHorizontal: 16,
  },
  heading: { fontSize: 16, fontWeight: "700", color: theme.colors.text, marginBottom: 6 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
  },
  optionText: { marginLeft: 12, flex: 1 },
  optionTitle: { fontSize: 15, fontWeight: "600", color: theme.colors.text },
  optionDesc: { fontSize: 12, color: theme.colors.textMuted, marginTop: 2 },
  cancel: {
    marginTop: 6,
    paddingVertical: 12,
    alignItems: "center",
    borderRadius: 12,
    backgroundColor: theme.colors.border,
  },
  cancelText: { fontSize: 15, fontWeight: "600", color: theme.colors.text },
});
