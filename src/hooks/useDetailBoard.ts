import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectDetailBoardDto } from "@/types";
import apiClient from "@/utils/api";
import AsyncStorage from "@react-native-async-storage/async-storage";

// 공용 클라이언트: 로그인 토큰을 자동으로 붙이고, 게스트 쿠키도 실어 보낸다(withCredentials)
const axiosInstance = apiClient;

export const useDetailBoard = () => {

  const [boardDetail, setBoardDetail] = useState<ConnectDetailBoardDto | null>(null); // ✨ 단일 게시글 상세 정보
  const [loadingBoardDetail, setLoadingBoardDetail] = useState(false); // ✨ 상세 로딩 상태
  const [boardDetailError, setBoardDetailError] = useState<string | null>(null); // ✨ 상세 에러 상태
  // 낙관적 업데이트가 실패했을 때 되돌릴 '직전 값'을 읽으려고 최신 상세를 ref 로도 들고 있는다
  const boardDetailRef = useRef<ConnectDetailBoardDto | null>(null);
  useEffect(() => {
    boardDetailRef.current = boardDetail;
  }, [boardDetail]);

  const loadBoardDetail = useCallback(async (id: number) => {
    setLoadingBoardDetail(true);
    setBoardDetailError(null);
    setBoardDetail(null); // 로딩 전에 기존 상세 정보 초기화

    try {
      const response = await axiosInstance.get<ConnectDetailBoardDto>(`/api/boards/${id}`);
      setBoardDetail(response.data);
    } catch (error: any) {
      console.error(`게시글 ID ${id} 상세 로드 실패:`, error);
      setBoardDetailError(error.message || "게시글 상세 정보를 불러오는데 실패했습니다.");
    } finally {
      setLoadingBoardDetail(false);
    }
  }, []);

  // 게시글 수정 (작성자 본인만 — 서버에서도 토큰으로 검증한다)
  // 응답을 기다리지 않고 화면에 먼저 반영한다(낙관적 업데이트). 실패하면 수정 전 값으로 되돌리고 에러를 던진다.
  const updateBoardDetail = useCallback(
    async (payload: {
      id: number;
      title: string;
      content: string;
      category: string;
      destination: string;
      maxCapacity: number;
      deadlineDts: string;
    }) => {
      const before = boardDetailRef.current;
      setBoardDetail((prev) => (prev && prev.id === payload.id ? { ...prev, ...payload } : prev));
      try {
        const accessToken = await AsyncStorage.getItem("accessToken");
        const response = await axiosInstance.put<ConnectDetailBoardDto>(
          `/api/boards/${payload.id}`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
          }
        );
        setBoardDetail((prev) => (prev && prev.id === payload.id ? response.data : prev));
        return response.data;
      } catch (error) {
        setBoardDetail((prev) => (prev && prev.id === payload.id ? before : prev));
        throw error;
      }
    },
    []
  );

  const deleteBoardDetail = useCallback(async (id: number) => {
    const accessToken = await AsyncStorage.getItem("accessToken");
    await axiosInstance.delete(`/api/boards/${id}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
    });
  }, []);

  // 모집 참여 / 참여 취소. 누르는 즉시 참여 상태·인원을 바꿔 보여주고(낙관적 업데이트),
  // 서버가 갱신된 글(인원 수, joined)을 돌려주면 그 값으로 맞춘다. 실패하면 누르기 전 상태로 되돌리고 에러를 던진다.
  const changeParticipation = useCallback(async (id: number, join: boolean) => {
    const before = boardDetailRef.current;
    setBoardDetail((prev) =>
      prev && prev.id === id && !!prev.joined !== join
        ? {
            ...prev,
            joined: join,
            currentParticipants: Math.max(0, prev.currentParticipants + (join ? 1 : -1)),
          }
        : prev
    );
    try {
      const response = join
        ? await axiosInstance.post<ConnectDetailBoardDto>(`/api/boards/${id}/participants`)
        : await axiosInstance.delete<ConnectDetailBoardDto>(`/api/boards/${id}/participants`);
      setBoardDetail((prev) => (prev && prev.id === id ? response.data : prev));
      return response.data;
    } catch (error) {
      setBoardDetail((prev) => (prev && prev.id === id ? before : prev));
      throw error;
    }
  }, []);

  const joinBoard = useCallback((id: number) => changeParticipation(id, true), [changeParticipation]);
  const leaveBoard = useCallback((id: number) => changeParticipation(id, false), [changeParticipation]);

  // 모집 채팅방 열기 (작성자·참여자만). 서버가 방이 없으면 만들고 나를 넣은 뒤 방 정보를 준다.
  const openBoardChatRoom = useCallback(async (id: number) => {
    const response = await axiosInstance.post<{ roomId: string; roomName: string }>(`/api/boards/${id}/chat-room`);
    return response.data;
  }, []);

  return {
    joinBoard,
    leaveBoard,
    openBoardChatRoom,
    boardDetail,
    loadingBoardDetail,
    boardDetailError,
    loadBoardDetail,
    updateBoardDetail,
    deleteBoardDetail,
  };
};
