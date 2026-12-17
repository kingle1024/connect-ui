import { useEffect, useCallback, useRef, useState, useContext } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  Text,
  View,
  FlatList,
  TouchableOpacity,
  TextInput,
  Dimensions,
  Keyboard,
  Platform,
  Animated,
  PanResponder,
  RefreshControl,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import Alert from '@blazejkustra/react-native-alert';
import { Post } from "@/types";
import localStyles from "./ConnectScreen.styles";
import FontAwesome6 from "@expo/vector-icons/FontAwesome6";
import {
  useBoard,
  CATEGORY_CUSTOM,
  CATEGORY_FILTER_ALL,
  SEARCH_FIELD_OPTIONS,
  SearchField,
} from "@/hooks/useBoard";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import RBSheet from "react-native-raw-bottom-sheet";
import PostItem from "./PostItem";
import dayjs from "dayjs";
import { isDeadlinePassed } from "@/utils/formatRelativeTime";
import { registerBackClose, useBackClose } from "@/navigation/webBackStack";
import { useActionSheet } from "@expo/react-native-action-sheet";
import Toast from "react-native-toast-message";
import apiClient from "@/utils/api";
import { useRootNavigation } from "@/hooks/useNavigation";
import AuthContext from "@/components/auth/AuthContext";
import NewPostSheet from "./NewPostSheet";
import theme from "@/modules/theme";

const screenHeight = Dimensions.get("window").height;

export default function ConnectScreen() {
  const navigation = useRootNavigation<"ConnectDetail" | "Signin">();
  const { user: me, guest, ensureActor } = useContext(AuthContext);
  // 글을 쓰는 주체: 회원 또는 (로그인하지 않았다면) 쿠키로 식별되는 게스트
  const actor = me ?? guest;
  const refRBSheet = useRef<any>(null);
  const filterSheetRef = useRef<any>(null);
  const flatListRef = useRef<FlatList<any>>(null);
  const insets = useSafeAreaInsets();
  const { showActionSheetWithOptions: rawShowActionSheet } = useActionSheet();
  // 액션시트도 휴대폰 뒤로가기로 닫히게 한다. 웹 액션시트는 Esc 키를 받으면 '취소'를 고른 것처럼 닫힌다.
  const showActionSheetWithOptions: typeof rawShowActionSheet = useCallback(
    (options, callback) => {
      const dispose = registerBackClose(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      rawShowActionSheet(options, (index) => {
        dispose();
        return callback(index);
      });
    },
    [rawShowActionSheet]
  );
  // 글쓰기·필터 시트가 열려 있는 동안 휴대폰 뒤로가기로 닫는다
  const [isPostSheetOpen, setIsPostSheetOpen] = useState(false);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  useBackClose(isPostSheetOpen, () => refRBSheet.current?.close());
  useBackClose(isFilterSheetOpen, () => filterSheetRef.current?.close());

  const pan = useRef(new Animated.Value(0)).current;
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (evt, gestureState) => {
        if (gestureState.dy > 0) {
          // 아래로 이동 중일 때
          pan.setValue(gestureState.dy);
        }
      },
      onPanResponderRelease: (evt, gestureState) => {
        if (gestureState.dy > 100) {
          // 충분히 아래로 드래그하면 닫기
          refRBSheet.current?.close();
        } else {
          // 닫지 않으면 원위치
          Animated.spring(pan, { toValue: 0, useNativeDriver: true }).start();
        }
      },
    })
  ).current;

  const [now, setNow] = useState(dayjs());
  const [refreshing, setRefreshing] = useState(false);
  const {
    posts,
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
    maxCapacityInput,
    setMaxCapacityInput,
    maxCapacityInputErrorText,
    resetMaxCapacityInput,
    validateMaxCapacity,
    categoryPreset,
    setCategoryPreset,
    customCategoryInput,
    setCustomCategoryInput,
    isCustomCategory,
    categoryInputErrorText,
    resetCategoryInput,
    deadlineDts,
    handleDeadlineDtsChange,
    savePost,
    deletePost,
  } = useBoard();

  const handleDelete = async (id: number) => {
    await deletePost(id);
  };

  // 아직 등록 응답을 기다리는 임시 글(음수 id)은 서버에 없으니 열거나 메뉴를 띄우지 않는다
  const showStillSaving = () =>
    Toast.show({
      type: "info",
      text1: "아직 등록 중이에요",
      text2: "잠시 후 다시 눌러 주세요.",
      visibilityTime: 1500,
      topOffset: insets.top,
    });

  const onPressListItem = (postId: number) => {
    if (postId < 0) {
      showStillSaving();
      return;
    }
    // 모집 글 열람은 로그인 없이 허용 (참여/작성/댓글 시점에만 로그인 안내)
    navigation.push("ConnectDetail", { parentId: postId });
  };

  const onPressCancel = () => {
    refRBSheet.current?.close();
  };

  // + 버튼을 누른 시점의 카테고리 탭. 등록을 마치면 이 탭이 선택된 상태로 돌아온다.
  const newPostSourceCategoryRef = useRef<string>(CATEGORY_FILTER_ALL);

  // 로그인하지 않았어도 글을 쓸 수 있다. 이때는 랜덤 닉네임 게스트로 작성된다.
  const onPressNewPost = async () => {
    newPostSourceCategoryRef.current = selectedCategory;
    // 특정 카테고리 탭에서 눌렀다면 작성 시트의 카테고리도 그 탭으로 미리 골라 둔다
    if (categories.includes(selectedCategory)) {
      setCategoryPreset(selectedCategory);
    }
    const writer = await ensureActor();
    if (writer) {
      refRBSheet.current?.open();
    } else {
      Alert.alert("잠시 후 다시 시도해주세요.", "작성자 정보를 준비하지 못했습니다.");
    }
  };

  const onPressPost = async () => {
    if (
      titleInputErrorText ||
      contentInputErrorText ||
      destinationInputErrorText ||
      maxCapacityInputErrorText ||
      categoryInputErrorText
    ) {
      return;
    }
    // 응답을 기다리지 않고 바로 시트를 닫고 목록 맨 위에 '등록 중' 글을 보여준다(낙관적 업데이트).
    // 입력값은 성공한 뒤에 비운다 — 실패하면 쓴 내용 그대로 시트를 다시 열어 바로 재시도할 수 있다.
    const saving = savePost();
    refRBSheet.current?.close();
    // + 버튼을 누른 탭이 선택된 상태로 돌아온다 (탭이 바뀌면 목록도 그 탭 기준으로 다시 불러온다)
    setSelectedCategory(newPostSourceCategoryRef.current);
    flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    Toast.show({
      type: 'success',
      text1: '게시글 등록 완료',
      visibilityTime: 2000,
      topOffset: insets.top,
    });
    try {
      await saving;
      resetTitleInput();
      resetContenInput();
      resetDestinationInput();
      resetMaxCapacityInput();
      resetCategoryInput();
    } catch (ex: any) {
      const data = ex?.response?.data;
      Toast.show({
        type: 'error',
        text1: '등록 실패 · 작성한 내용을 다시 열었어요',
        text2:
          (typeof data === 'string' && data) || data?.message || '게시글 등록 중 오류가 발생했습니다.',
        visibilityTime: 4000,
        topOffset: insets.top,
      });
      refRBSheet.current?.open();
    }
  };

  const onPressMore = async (item: Post) => {
    if (item.id < 0) {
      showStillSaving();
      return;
    }
    const me = actor ?? (await ensureActor());
    if (me) {
      // Build action sheet options conditionally: include "삭제" only for the author
      const baseOptions = ["참여하기"];
      const authorOptions: string[] = me && item.userId === me.userId ? ["삭제"] : [];
      const otherOptions = ["신고하기", "취소"];
      const options = [...baseOptions, ...authorOptions, ...otherOptions];
      const cancelButtonIndex = options.length - 1;

      const destructiveIndexes: number[] = [];
      const deleteIndex = options.indexOf("삭제");
      const reportIndex = options.indexOf("신고하기");
      if (deleteIndex !== -1) destructiveIndexes.push(deleteIndex);
      if (reportIndex !== -1) destructiveIndexes.push(reportIndex);

      showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex,
          destructiveButtonIndex: destructiveIndexes,
          title: item.title,
          message: `${item.content.substring(0, 50)}...`,
        },
        (buttonIndex) => {
          const joinIndex = options.indexOf("참여하기");
          if (buttonIndex === joinIndex) {
            // If this is the user's own post, inform already participating
            if (item.userId === me?.userId) {
              Toast.show({
                type: "info",
                text1: "이미 참여되어 있습니다",
                visibilityTime: 2000,
                topOffset: insets.top,
              });
            } else if (item.maxCapacity === item.currentParticipants) {
              Toast.show({
                type: "error",
                text1: "모집 마감!",
                text2: `${item.title} 모집이 마감되었습니다.`,
                visibilityTime: 3000,
                topOffset: insets.top,
              });
            } else if (isDeadlinePassed(item.deadlineDts)) {
              Toast.show({
                type: "error",
                text1: "모집 마감!",
                text2: `${item.title} 모집이 마감되었습니다.`,
                visibilityTime: 3000,
                topOffset: insets.top,
              });
            } else {
              Alert.alert(
                "참여하시겠습니까?",
                "지금 참여하면 합류할 수 있어요!",
                [
                  {
                    text: "참여",
                    onPress: () => onPressJoin(item),
                  },
                  { text: "다음에" },
                ]
              );
            }
          } else if (buttonIndex === deleteIndex) {
            Alert.alert("게시글 삭제", "게시글을 삭제하시겠습니까?", [
              { text: "삭제", onPress: () => handleDelete(item.id) },
              { text: "취소" },
            ]);
          } else if (buttonIndex === reportIndex) {
            Alert.alert("신고하시겠습니까?", "신고하면 관리자가 확인합니다.", [
              {
                text: "신고",
                onPress: () => onPressReport(item),
              },
              { text: "다음에" },
            ]);
          }
        }
      );
    } else {
      Alert.alert("잠시 후 다시 시도해주세요.", "작성자 정보를 준비하지 못했습니다.");
    }
  };

  // 모집 참여 (서버에 저장). 응답을 기다리지 않고 참여 인원을 바로 +1 해서 보여주고(낙관적 업데이트),
  // 성공하면 서버 인원으로 맞추고, 실패하면 원래 인원으로 되돌린다.
  const onPressJoin = async (item: Post) => {
    const optimisticCount = item.currentParticipants + 1;
    const setCount = (count: number, onlyIf?: number) =>
      setPosts((prev) =>
        prev.map((p) =>
          p.id === item.id && (onlyIf === undefined || p.currentParticipants === onlyIf)
            ? { ...p, currentParticipants: count }
            : p
        )
      );
    setCount(optimisticCount);
    Toast.show({
      type: "success",
      text1: "참여 완료!",
      text2: `${item.title} 모집에 참여했습니다.`,
      visibilityTime: 3000,
      topOffset: insets.top,
    });
    try {
      const { data } = await apiClient.post<Post>(`/api/boards/${item.id}/participants`);
      setCount(data.currentParticipants);
    } catch (error: any) {
      // 그 사이 목록을 다시 불러와 다른 값이 됐다면 서버 값이 맞으니 건드리지 않는다
      setCount(item.currentParticipants, optimisticCount);
      Toast.show({
        type: "error",
        text1: "참여 실패 · 참여 전으로 되돌렸어요",
        text2:
          typeof error?.response?.data === "string"
            ? error.response.data
            : "참여 중 오류가 발생했습니다.",
        visibilityTime: 3000,
        topOffset: insets.top,
      });
    }
  };

  const onPressReport = (item: Post) => {
    Toast.show({
      type: "info",
      text1: "신고 완료!",
      text2: `${item.title} 게시글을 신고했습니다.`,
      visibilityTime: 3000,
      topOffset: insets.top,
    });
  };

  useEffect(() => {
    const fetch = async () => {
      try {
        await loadPosts();
        loadCategories();
        setNow(dayjs());
      } finally {
        setRefreshing(false);
      }
    };
    if (refreshing) {
      fetch();
    }
  }, [refreshing, loadPosts, loadCategories]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const interval = setInterval(() => {
      const newNow = dayjs();
      setNow(newNow);
    }, 2000);

    return () => {
      clearInterval(interval);
    };
  });

  // 상세 화면에서 삭제·수정 후 돌아왔을 때도 목록이 최신 상태가 되도록
  // 마운트 시점이 아니라 화면이 포커스될 때마다 다시 불러온다
  useFocusEffect(
    useCallback(() => {
      loadPosts();
    }, [loadPosts])
  );

  const onRefresh = () => {
    setRefreshing(true);
  };

  const onEndReached = () => {
    if (!refreshing && hasNextPage) {
      loadMorePosts();
    }
  };

  const onPressCategory = (category: string) => {
    if (category === selectedCategory) {
      return;
    }
    setSelectedCategory(category);
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const categoryFilters = [CATEGORY_FILTER_ALL, ...categories];
  // 작성 시트의 카테고리 칩도 같은 목록을 쓰고, 마지막에 '직접입력'만 덧붙인다
  const categoryOptions = [...categories, CATEGORY_CUSTOM];

  const onPressFilter = () => {
    filterSheetRef.current?.open();
  };

  // 필터 시트 '적용' 버튼
  const onPressApplyFilter = () => {
    Keyboard.dismiss();
    applySearch();
    filterSheetRef.current?.close();
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  // 필터 시트 '초기화' 버튼
  const onPressResetFilter = () => {
    clearSearch();
    filterSheetRef.current?.close();
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const searchFieldLabel =
    SEARCH_FIELD_OPTIONS.find((o) => o.key === searchField)?.label ?? "제목";
  const hasActiveSearch =
    appliedFilter.keyword.length > 0 || appliedFilter.openOnly;

  return (
    <SafeAreaView
      edges={["right", "left"]}
      style={{ flex: 1, paddingTop: 12, backgroundColor: theme.colors.background }}
    >
      <View style={localStyles.filterHeaderRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={localStyles.filterBar}
          style={localStyles.filterBarScroll}
        >
          {categoryFilters.map((category) => {
            const selected = category === selectedCategory;
            return (
              <TouchableOpacity
                key={category}
                style={[
                  localStyles.filterChip,
                  selected && localStyles.filterChipSelected,
                ]}
                onPress={() => onPressCategory(category)}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    localStyles.filterChipText,
                    selected && localStyles.filterChipTextSelected,
                  ]}
                >
                  {category}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        {/* 검색 필터 버튼. 필터가 적용되어 있으면 점으로 표시한다 */}
        <TouchableOpacity
          style={localStyles.filterIconButton}
          onPress={onPressFilter}
          activeOpacity={0.85}
          accessibilityLabel="검색 필터"
        >
          <FontAwesome6
            name="filter"
            size={15}
            color={
              hasActiveSearch ? theme.colors.primary : theme.colors.textSecondary
            }
          />
          {hasActiveSearch && <View style={localStyles.filterActiveDot} />}
        </TouchableOpacity>
      </View>
      <FlatList
        ref={flatListRef}
        data={posts}
        renderItem={({ item }) => (
          <PostItem
            item={item}
            now={now}
            me={actor}
            insets={insets}
            onPressListItem={onPressListItem}
            onPressMore={onPressMore}
          />
        )}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={localStyles.listContainer}
        ListEmptyComponent={
          postsStatus === "error" ? (
            <View style={localStyles.emptyContainer}>
              <Text style={localStyles.errorTitle}>모집 글을 불러오지 못했어요.</Text>
              <Text style={localStyles.emptyText}>잠시 후 다시 시도해 주세요.</Text>
              <TouchableOpacity
                style={localStyles.retryButton}
                onPress={onRefresh}
                disabled={refreshing}
              >
                <Text style={localStyles.retryButtonText}>
                  {refreshing ? "불러오는 중..." : "다시 시도"}
                </Text>
              </TouchableOpacity>
            </View>
          ) : postsStatus === "loading" ? (
            <View style={localStyles.emptyContainer}>
              <ActivityIndicator color={theme.colors.primary} />
            </View>
          ) : (
          <View style={localStyles.emptyContainer}>
            <Text style={localStyles.emptyText}>
              {hasActiveSearch
                ? "검색 조건에 맞는 모집 글이 없어요."
                : selectedCategory === CATEGORY_FILTER_ALL
                ? "아직 등록된 모집 글이 없어요."
                : `'${selectedCategory}' 카테고리에 모집 글이 없어요.`}
            </Text>
          </View>
          )
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.1}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      />
      {/* 검색 필터 시트 */}
      <RBSheet
        ref={filterSheetRef}
        onOpen={() => setIsFilterSheetOpen(true)}
        onClose={() => setIsFilterSheetOpen(false)}
        useNativeDriver={false}
        height={340}
        closeOnPressMask={true}
        customStyles={{
          wrapper: {
            backgroundColor: "rgba(25, 31, 40, 0.5)",
          },
          container: {
            borderTopLeftRadius: theme.radius.xl,
            borderTopRightRadius: theme.radius.xl,
            backgroundColor: theme.colors.surface,
          },
        }}
      >
        <View style={localStyles.filterSheetContainer}>
          <Text style={localStyles.filterSheetTitle}>검색 필터</Text>
          <Text style={localStyles.filterSheetLabel}>검색 대상</Text>
          <View style={localStyles.searchFieldRow}>
            {SEARCH_FIELD_OPTIONS.map((option) => {
              const selected = option.key === searchField;
              return (
                <TouchableOpacity
                  key={option.key}
                  style={[
                    localStyles.searchFieldChip,
                    selected && localStyles.filterChipSelected,
                  ]}
                  onPress={() => setSearchField(option.key)}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      localStyles.searchFieldChipText,
                      selected && localStyles.filterChipTextSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={localStyles.searchBar}>
            <FontAwesome6
              name="magnifying-glass"
              size={14}
              color={theme.colors.textMuted}
            />
            <TextInput
              style={localStyles.searchInput}
              value={searchKeyword}
              onChangeText={setSearchKeyword}
              placeholder={`${searchFieldLabel} 검색어 입력`}
              placeholderTextColor={theme.colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={onPressApplyFilter}
            />
            {searchKeyword.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchKeyword("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="검색어 지우기"
              >
                <FontAwesome6
                  name="circle-xmark"
                  size={16}
                  color={theme.colors.textMuted}
                />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            style={localStyles.openOnlyRow}
            onPress={() => setOpenOnly(!openOnly)}
            activeOpacity={0.7}
          >
            <FontAwesome6
              name={openOnly ? "square-check" : "square"}
              size={18}
              color={openOnly ? theme.colors.primary : theme.colors.textMuted}
            />
            <Text style={localStyles.openOnlyText}>모집 미완료만 보기</Text>
          </TouchableOpacity>
          <View style={localStyles.filterSheetActions}>
            <TouchableOpacity
              style={localStyles.resetButton}
              onPress={onPressResetFilter}
              activeOpacity={0.85}
            >
              <Text style={localStyles.resetButtonText}>초기화</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={localStyles.applyButton}
              onPress={onPressApplyFilter}
              activeOpacity={0.85}
            >
              <Text style={localStyles.applyButtonText}>적용</Text>
            </TouchableOpacity>
          </View>
        </View>
      </RBSheet>
      <TouchableOpacity onPress={onPressNewPost} activeOpacity={0.85} style={localStyles.fab}>
        <FontAwesome6 name="add" size={22} color={theme.colors.white} />
      </TouchableOpacity>
      <RBSheet
        ref={refRBSheet}
        onOpen={() => setIsPostSheetOpen(true)}
        onClose={() => setIsPostSheetOpen(false)}
        useNativeDriver={false}
        height={screenHeight * 0.9}
        closeOnPressMask={true}
        customStyles={{
          wrapper: {
            backgroundColor: "rgba(25, 31, 40, 0.5)",
          },
          draggableIcon: {
            backgroundColor: theme.colors.border,
            width: 40,
            height: 4,
          },
          container: {
            borderTopLeftRadius: theme.radius.xl,
            borderTopRightRadius: theme.radius.xl,
            backgroundColor: theme.colors.surface,
          },
        }}
        customAvoidingViewProps={{
          enabled: false,
        }}
      >
        <NewPostSheet
          screenHeight={screenHeight}
          pan={pan}
          panResponder={panResponder}
          onPressCancel={onPressCancel}
          onPressPost={onPressPost}

          titleInput={titleInput}
          setTitleInput={setTitleInput}
          titleInputErrorText={titleInputErrorText}
          validateTitle={validateTitle}

          contentInput={contentInput}
          setContentInput={setContentInput}
          contentInputErrorText={contentInputErrorText}
          validateContent={validateContent}

          destinationInput={destinationInput}
          setDestinationInput={setDestinationInput}
          destinationInputErrorText={destinationInputErrorText}
          validateDestination={validateDestination}

          maxCapacityInput={maxCapacityInput}
          setMaxCapacityInput={setMaxCapacityInput}
          maxCapacityInputErrorText={maxCapacityInputErrorText}
          validateMaxCapacity={validateMaxCapacity}

          categoryOptions={categoryOptions}
          categoryPreset={categoryPreset}
          setCategoryPreset={setCategoryPreset}
          customCategoryInput={customCategoryInput}
          setCustomCategoryInput={setCustomCategoryInput}
          isCustomCategory={isCustomCategory}
          categoryInputErrorText={categoryInputErrorText}

          deadlineDts={deadlineDts}
          handleDeadlineDtsChange={handleDeadlineDtsChange}
        />
      </RBSheet>
    </SafeAreaView>
  );
}
