import { Platform } from "react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import { Post } from "@/types";

import { useContext } from "react";
import AuthContext from "@/components/auth/AuthContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import dayjs from "dayjs";
import { toDeadlinePayload } from "@/utils/formatRelativeTime";
import apiClient from "@/utils/api";
import Constants from "expo-constants";
import Toast from "react-native-toast-message";
import {
  isPostDeletePending,
  markPostDeleted,
  unmarkPostDeleted,
  usePendingPostDeletes,
} from "@/modules/pendingPostDeletes";
import {
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import {
  CATEGORY_CUSTOM,
  CATEGORY_FILTER_ALL,
  CATEGORY_PRESETS,
  CATEGORY_ETC,
  useCategories,
} from "@/hooks/useCategories";

type PostListResponse = {
  // 서버는 다음 페이지 번호를 내려준다 (없으면 null). BoardService.getAllBoards 참고
  nextPageToken: number | null;
  posts: Post[];
};

// 카테고리 관련 상수/조회는 useCategories 로 옮겼다 (수정 폼에서도 같은 목록을 쓴다).
// 기존 import 경로를 유지하기 위해 여기서 다시 내보낸다.
export {
  CATEGORY_PRESETS,
  CATEGORY_CUSTOM,
  CATEGORY_ETC,
  CATEGORY_FILTER_ALL,
} from "@/hooks/useCategories";

// 검색 대상 필드. key는 서버 쿼리 파라미터 이름과 동일하다 (BoardController.getBoards)
export const SEARCH_FIELD_OPTIONS = [
  { key: "title", label: "제목" },
  { key: "content", label: "내용" },
  { key: "destination", label: "장소" },
] as const;
export type SearchField = (typeof SEARCH_FIELD_OPTIONS)[number]["key"];

// 목록 조회 제한 시간. 넘기면 오류 안내를 띄운다
const POST_LIST_TIMEOUT_MS = 15000;

export const useBoard = () => {
  const [posts, setPosts] = useState<Post[]>([]);
  // 목록 조회 상태. 실패를 '글 없음'과 구분해서 보여주려고 둔다
  // (서버가 DB 에 못 붙어 응답이 멈췄을 때 빈 목록이 "등록된 글이 없어요"로 보여 데이터가 사라진 줄 알았다)
  const [postsStatus, setPostsStatus] = useState<"loading" | "ok" | "error">("loading");
  // 카테고리 필터. CATEGORY_FILTER_ALL이면 전체 조회
  const [selectedCategory, setSelectedCategory] = useState<string>(CATEGORY_FILTER_ALL);
  // 검색 필터. 필터 시트에서 편집 중인 값(searchField/searchKeyword/openOnly)과
  // 실제 조회에 쓰는 값(appliedFilter)을 분리해서 '적용'을 눌렀을 때만 조회한다.
  const [searchField, setSearchField] = useState<SearchField>("title");
  const [searchKeyword, setSearchKeyword] = useState<string>("");
  // 모집 미완료(정원 미달 + 마감 전)만 보기
  const [openOnly, setOpenOnly] = useState<boolean>(false);
  const [appliedFilter, setAppliedFilter] = useState<{
    field: SearchField;
    keyword: string;
    openOnly: boolean;
  }>({ field: "title", keyword: "", openOnly: false });
  const { categories, loadCategories: fetchCategories } = useCategories();
  // 첫 조회 전에는 다음 페이지가 있는지 알 수 없다. true로 두면 FlatList 마운트 직후
  // onEndReached가 발화해 0페이지를 한 번 더 붙여 목록 전체가 중복된다.
  const [hasNextPage, setHasNextPage] = useState<boolean>(false);
  const [nextPageCursor, setNextPageCursor] = useState<number | null>(null);
  const loadingMoreRef = useRef(false);
  const [titleInput, setTitleInput] = useState<string>("");
  const [contentInput, setContentInput] = useState<string>("");
  // 새 모집글 기본값: 도착지 강촌, 최대 모집 인원 4명 (작성 후 초기화할 때도 이 값으로 돌아간다)
  const DEFAULT_DESTINATION = "강촌";
  const DEFAULT_MAX_CAPACITY = "4";
  const [destinationInput, setDestinationInput] = useState(DEFAULT_DESTINATION);
  const [categoryPreset, setCategoryPreset] = useState<string>(CATEGORY_PRESETS[0]);
  const [customCategoryInput, setCustomCategoryInput] = useState("");
  const [maxCapacityInput, setMaxCapacityInputRaw] = useState(DEFAULT_MAX_CAPACITY);
  // null = '마감 시까지'(날짜 제한 없음). 새 글의 기본값
  const [deadlineDts, setDeadlineDts] = useState<Date | null>(null);
  const insets = useSafeAreaInsets();
  const API_BASE_URL = Constants.expoConfig?.extra?.API_BASE_URL ?? "";
  // 공용 클라이언트: 로그인 토큰을 자동으로 붙이고, 게스트 쿠키도 실어 보낸다(withCredentials)
  const axiosInstance = apiClient;

  const titleInputErrorText = useMemo(() => {
    if (titleInput.length === 0) {
      return "제목을 입력해주세요.";
    }
    return "";
  }, [titleInput]);

  const contentInputErrorText = useMemo(() => {
    if (contentInput.length === 0) {
      return "내용을 입력해주세요.";
    }
    return "";
  }, [contentInput]);

  const destinationInputErrorText = useMemo(() => {
    if (destinationInput.length === 0) {
      return "도착지를 입력해주세요.";
    }
    return "";
  }, [destinationInput]);

  const isCustomCategory = categoryPreset === CATEGORY_CUSTOM;
  const categoryInput = isCustomCategory
    ? customCategoryInput.trim()
    : categoryPreset;

  const categoryInputErrorText = useMemo(() => {
    if (isCustomCategory && customCategoryInput.trim().length === 0) {
      return "카테고리를 입력해주세요.";
    }
    return "";
  }, [isCustomCategory, customCategoryInput]);

  const maxCapacityInputErrorText = useMemo(() => {
    if (maxCapacityInput.length === 0) {
      return "본인 포함 최대 모집 인원을 입력해주세요.";
    }
    if (!/^[2-9]\d*$/.test(maxCapacityInput)) {
      return "2명 이상의 인원을 입력해주세요";
    }
    return "";
  }, [maxCapacityInput]);

  const validateTitle = useCallback(() => {
    // titleInputErrorText가 존재하지 않으면 유효함
    return titleInputErrorText === '';
  }, [titleInputErrorText]);

  const validateContent = useCallback(() => {
    return contentInputErrorText === '';
  }, [contentInputErrorText]);

  const validateDestination = useCallback(() => {
    return destinationInputErrorText === '';
  }, [destinationInputErrorText]);

  const validateMaxCapacity = useCallback(() => {
    return maxCapacityInputErrorText === '';
  }, [maxCapacityInputErrorText]);

  const validateCategory = useCallback(() => {
    return categoryInputErrorText === '';
  }, [categoryInputErrorText]);

  const resetCategoryInput = () => {
    setCategoryPreset(categories[0] ?? CATEGORY_PRESETS[0]);
    setCustomCategoryInput("");
  };

  const handleDeadlineDtsChange = (value: Date | null) => {
    setDeadlineDts(value);
  };

  const resetTitleInput = () => setTitleInput("");
  const resetContenInput = () => setContentInput("");
  const resetDestinationInput = () => setDestinationInput(DEFAULT_DESTINATION);
  const resetMaxCapacityInput = () => setMaxCapacityInputRaw(DEFAULT_MAX_CAPACITY);

  // 인원수는 숫자만 허용 (웹에서는 keyboardType="numeric"이 입력을 막지 않음)
  const setMaxCapacityInput = useCallback((text: string) => {
    setMaxCapacityInputRaw(text.replace(/[^0-9]/g, ""));
  }, []);

  // 필터 칩 목록을 새로 받아온다.
  // 작성 폼의 선택값이 갱신된 목록에 없으면 첫 카테고리로 보정한다
  // (직접입력을 선택 중이면 그대로 둔다)
  const loadCategories = useCallback(async () => {
    const next = await fetchCategories();
    setCategoryPreset((prev) =>
      prev === CATEGORY_CUSTOM || next.includes(prev) ? prev : next[0]
    );
  }, [fetchCategories]);

  // 목록 조회에 쓰는 필터 파라미터 (카테고리 + 검색어 + 모집 미완료)
  const buildFilterParams = useCallback(() => {
    const params: Record<string, string | boolean> = {};
    if (selectedCategory !== CATEGORY_FILTER_ALL) {
      params.category = selectedCategory;
    }
    if (appliedFilter.keyword) {
      params[appliedFilter.field] = appliedFilter.keyword;
    }
    if (appliedFilter.openOnly) {
      params.openOnly = true;
    }
    return params;
  }, [selectedCategory, appliedFilter]);

  // 필터 시트의 '적용' 버튼. 편집 중인 값을 적용해 첫 페이지부터 다시 조회하게 한다
  const applySearch = useCallback(() => {
    setAppliedFilter({
      field: searchField,
      keyword: searchKeyword.trim(),
      openOnly,
    });
  }, [searchField, searchKeyword, openOnly]);

  // 필터 시트의 '초기화' 버튼. 편집 값과 적용 값을 모두 기본값으로 되돌린다
  const clearSearch = useCallback(() => {
    setSearchField("title");
    setSearchKeyword("");
    setOpenOnly(false);
    setAppliedFilter({ field: "title", keyword: "", openOnly: false });
  }, []);

  // 등록 요청을 보냈지만 아직 응답이 오지 않은 임시 글 (key = 음수 임시 id)
  const pendingCreatesRef = useRef<Map<number, Post>>(new Map());

  // 지금 보고 있는 카테고리 탭에 이 글이 보여야 하는지.
  // '기타' 필터일 때는 직접입력 카테고리도 서버와 동일하게 포함시킨다.
  const matchesFilter = useCallback(
    (post: Post) =>
      selectedCategory === CATEGORY_FILTER_ALL ||
      selectedCategory === post.category ||
      (selectedCategory === CATEGORY_ETC && !categories.includes(post.category)),
    [selectedCategory, categories]
  );
  // loadPosts 가 카테고리 목록이 바뀔 때마다 새로 만들어져 목록을 또 부르지 않도록 ref 로 읽는다
  const matchesFilterRef = useRef(matchesFilter);
  matchesFilterRef.current = matchesFilter;

  const loadPosts = useCallback(async () => {
    try {
      const postResults = await axiosInstance.get<PostListResponse>(
        "/api/boards",
        {
          params: buildFilterParams(),
          // 서버가 응답 없이 멈추면 무한정 기다리지 않고 실패로 보여준다
          timeout: POST_LIST_TIMEOUT_MS,
        }
      );

      const postData = postResults.data;
      const serverPosts: Post[] = postData.posts.map((item) => ({
        id: item.id,
        title: item.title,
        content: item.content,
        category: item.category,
        commentCount: item.commentCount,
        userId: item.userId,
        userName: item.userName,
        insertDts: item.insertDts,
        deadlineDts: item.deadlineDts,
        destination: item.destination,
        maxCapacity: item.maxCapacity,
        currentParticipants: item.currentParticipants,
        verified: item.verified,
      }));
      // 아직 등록 응답을 기다리는 임시 글은 다시 불러와도 사라지지 않게 맨 위에 유지한다
      const pendingCreates = Array.from(pendingCreatesRef.current.values()).filter((p) =>
        matchesFilterRef.current(p)
      );
      setPosts([...pendingCreates, ...serverPosts]);
      setHasNextPage(postData.nextPageToken != null);
      setNextPageCursor(postData.nextPageToken ?? null);
      setPostsStatus("ok");
    } catch (ex) {
      console.error(ex);
      setPostsStatus("error");
    }
  }, [buildFilterParams]);

  const loadMorePosts = useCallback(async () => {
    // 다음 페이지가 없거나 이미 불러오는 중이면 중단.
    // (가드가 없으면 같은 페이지를 중복으로 붙여 FlatList key가 충돌한다)
    if (nextPageCursor == null || loadingMoreRef.current) {
      return;
    }
    loadingMoreRef.current = true;
    try {
      const postResults = await axiosInstance.get<PostListResponse>(
        "/api/boards",
        {
          params: {
            // 서버는 Spring Pageable을 쓰므로 page 파라미터로 보내야 한다
            page: nextPageCursor,
            ...buildFilterParams(),
          },
        }
      );
      const postData = postResults.data;
      setPosts((prevData) => {
        const seenIds = new Set(prevData.map((p) => p.id));
        const nextPagePosts = postData.posts
          .filter((item) => !seenIds.has(item.id))
          .map((item) => ({
            id: item.id,
            title: item.title,
            content: item.content,
            category: item.category,
            commentCount: item.commentCount,
            userId: item.userId,
            userName: item.userName,
            insertDts: item.insertDts,
            deadlineDts: item.deadlineDts,
            destination: item.destination,
            maxCapacity: item.maxCapacity,
            currentParticipants: item.currentParticipants,
            verified: item.verified,
          }));
        return prevData.concat(nextPagePosts);
      });
      setHasNextPage(postData.nextPageToken != null);
      setNextPageCursor(postData.nextPageToken ?? null);
    } catch (ex) {
      console.error(ex);
    } finally {
      loadingMoreRef.current = false;
    }
  }, [nextPageCursor, buildFilterParams]);

  const { user, guest } = useContext(AuthContext);

  // 글 등록. 응답을 기다리지 않고 임시 글(음수 id, pending)을 목록 맨 위에 바로 그리고,
  // 성공하면 서버 값으로 바꿔 끼운다. 실패하면 임시 글을 걷어내고 에러를 던진다(호출자가 안내·재시도).
  const savePost = useCallback(async () => {
    const payload = {
      title: titleInput,
      content: contentInput,
      category: categoryInput,
      userId: user?.userId ?? "anonymous",
      userName: user?.name ?? "익명",
      deadlineDts: toDeadlinePayload(deadlineDts),
      destination: destinationInput,
      maxCapacity: parseInt(maxCapacityInput || "0", 10) || 0,
      currentParticipants: 1,
    };
    const writer = user ?? guest;
    const tempId = -Date.now();
    const tempPost: Post = {
      ...payload,
      id: tempId,
      userId: writer?.userId ?? payload.userId,
      userName: writer?.name ?? payload.userName,
      commentCount: 0,
      insertDts: dayjs().format("YYYY-MM-DDTHH:mm:ss"),
      verified: !!user?.verified,
      pending: true,
    };
    pendingCreatesRef.current.set(tempId, tempPost);
    if (matchesFilterRef.current(tempPost)) {
      setPosts((prev) => [tempPost, ...prev]);
    }
    const dropTemp = () => {
      pendingCreatesRef.current.delete(tempId);
      setPosts((prev) => prev.filter((p) => p.id !== tempId));
    };

    try {
      const resp = await axiosInstance.post("/api/boards", payload);
      const created = resp.data;

      const newPost: Post = {
        id: created.id,
        title: created.title,
        content: created.content,
        category: created.category ?? payload.category,
        commentCount: created.commentCount ?? 0,
        userId: created.userId ?? payload.userId,
        userName: created.userName ?? payload.userName,
        insertDts: created.insertDts ?? new Date().toISOString(),
        deadlineDts: created.deadlineDts ?? payload.deadlineDts,
        destination: created.destination ?? payload.destination,
        maxCapacity: created.maxCapacity ?? payload.maxCapacity,
        currentParticipants: created.currentParticipants ?? payload.currentParticipants,
        verified: created.verified ?? false,
      };

      // 임시 글을 서버 값으로 바꿔 끼운다 (그 사이 목록을 다시 불러왔어도 임시 글은 유지돼 있다)
      pendingCreatesRef.current.delete(tempId);
      setPosts((prev) => {
        const withoutDup = prev.filter((p) => p.id !== newPost.id);
        return withoutDup.some((p) => p.id === tempId)
          ? withoutDup.map((p) => (p.id === tempId ? newPost : p))
          : withoutDup;
      });
      // 정렬·commentCount 등 서버 기준으로 뒤에서 조용히 맞춘다 (기다리지 않음)
      loadPosts();
      // 직접입력으로 새 카테고리가 생겼을 수 있으므로 필터 칩도 갱신
      loadCategories();
      return newPost;
    } catch (ex) {
      console.error("savePost failed", ex);
      dropTemp();
      throw ex;
    }
  }, [
    titleInput,
    contentInput,
    categoryInput,
    destinationInput,
    maxCapacityInput,
    deadlineDts,
    user,
    guest,
    loadPosts,
    loadCategories,
  ]);

  const deletePost = useCallback(
    // 응답을 기다리지 않고 목록에서 바로 뺀다(낙관적 업데이트). 실패하면 다시 보여주고 에러를 알린다.
    async (id: number) => {
      markPostDeleted(id);
      Toast.show({
        type: 'success',
        text1: '게시글 삭제 완료',
        visibilityTime: 2000,
        topOffset: insets.top,
      });
      try {
        const accessToken = await AsyncStorage.getItem("accessToken");
        await axiosInstance.delete(`/api/boards/${id}`, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        });
        unmarkPostDeleted(id);
        setPosts((prev) => prev.filter((p) => p.id !== id));
      } catch (ex: any) {
        // 숨겨 두었던 글을 제자리에 다시 보여준다
        unmarkPostDeleted(id);
        const data = ex?.response?.data;
        const reason =
          data?.code === 'AUTHENTICATION_REQUIRED' && data?.message
            ? data.message
            : typeof data === 'string' && data
              ? data
              : '게시글 삭제 중 오류가 발생했습니다.';
        Toast.show({
          type: 'error',
          text1: '삭제 실패 · 게시글을 되돌렸어요',
          text2: reason,
          visibilityTime: 3000,
          topOffset: insets.top,
        });
      }
    },
    [insets.top]
  );

  // 삭제 요청 중인 글은 응답 전이라도 목록에서 숨긴다
  const pendingDeletesVersion = usePendingPostDeletes();
  const visiblePosts = useMemo(
    () => posts.filter((p) => !isPostDeletePending(p.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [posts, pendingDeletesVersion]
  );

  return {
    posts: visiblePosts,
    postsStatus,
    setPosts,
    loadPosts,
    loadMorePosts,
    hasNextPage,
    categories,
    loadCategories,
    selectedCategory,
    setSelectedCategory,
    searchField,
    setSearchField,
    searchKeyword,
    setSearchKeyword,
    openOnly,
    setOpenOnly,
    appliedFilter,
    applySearch,
    clearSearch,
    titleInput,
    setTitleInput,
    titleInputErrorText,
    resetTitleInput,
    validateTitle,
    contentInput,
    setContentInput,
    contentInputErrorText,
    resetContenInput,
    validateContent,
    destinationInput,
    setDestinationInput,
    destinationInputErrorText,
    resetDestinationInput,
    validateDestination,
    categoryPreset,
    setCategoryPreset,
    customCategoryInput,
    setCustomCategoryInput,
    isCustomCategory,
    categoryInputErrorText,
    resetCategoryInput,
    validateCategory,
    maxCapacityInput,
    setMaxCapacityInput,
    maxCapacityInputErrorText,
    resetMaxCapacityInput,
    validateMaxCapacity,
    deadlineDts,
    setDeadlineDts,
    handleDeadlineDtsChange,
    savePost,
    deletePost,
  };
};
