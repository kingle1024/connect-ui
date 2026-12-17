// 삭제 요청을 보냈지만 아직 서버 응답이 오지 않은 게시글 id 목록.
// 상세 화면에서 삭제하면 응답을 기다리지 않고 바로 목록으로 돌아가는데,
// 목록은 포커스될 때 다시 조회하므로 서버가 아직 지우기 전이면 글이 다시 보인다.
// 목록(useBoard)은 여기 있는 id 를 숨기고, 삭제가 실패해 빠지면 다시 보여준다.
import { useEffect, useState } from "react";

const pending = new Set<number>();
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((fn) => fn());

export const markPostDeleted = (id: number) => {
  pending.add(id);
  emit();
};

export const unmarkPostDeleted = (id: number) => {
  if (pending.delete(id)) emit();
};

export const isPostDeletePending = (id: number) => pending.has(id);

// 목록이 다시 그려지도록 바뀔 때마다 숫자를 올려 준다
export const usePendingPostDeletes = () => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fn = () => setVersion((v) => v + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return version;
};
