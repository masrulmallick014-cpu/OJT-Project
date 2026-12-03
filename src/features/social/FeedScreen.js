import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useFeed, useFriendRequests } from '../../lib/communityStore';
import { useWellness } from '../../context/WellnessContext';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../../theme/colors';
import { Avatar } from '../../components/common/Avatar';
import { Icon } from '../../components/common/Icon';
import { formatRelativeTime } from '../../utils/time';
import { CrossCompanyCarousel } from './CrossCompanyCarousel';
import { RequestsInboxModal } from './RequestsInboxModal';
import { ChatRoomScreen } from './ChatRoomScreen';
import {
  triggerHapticImpact,
  triggerHapticNotification,
  triggerHapticSelection,
} from '../../utils/haptics';

const REPORT_REASONS = [
  'Harassment or Bullying',
  'Spam or Misleading Content',
  'Inappropriate Workplace Content',
  'Privacy or Personal Data Violation',
];

// short labels for the report reasons (the long text is what gets saved)
const REPORT_REASON_LABELS = {
  'Harassment or Bullying': '😠 Bullying',
  'Spam or Misleading Content': '📢 Spam',
  'Inappropriate Workplace Content': '🚫 Not OK for work',
  'Privacy or Personal Data Violation': '🔒 Private info',
};

const TILE_GRADIENTS = [
  ['#FF9A62', '#F0386B'],
  ['#8B5CF6', '#EC4899'],
  ['#6366F1', '#06B6D4'],
  ['#F59E0B', '#EF4444'],
  ['#10B981', '#3B82F6'],
  ['#A855F7', '#6366F1'],
];
const tileGradientFor = (id) => {
  let sum = 0;
  for (const ch of String(id)) sum = (sum + ch.charCodeAt(0)) % 997;
  return TILE_GRADIENTS[sum % TILE_GRADIENTS.length];
};
// short posts are shown as a big colorful tile, long ones as normal text
const isTilePost = (post) => post.post_type !== 'POLL' && post.content.length <= 160;

export const FeedScreen = () => {
  const {
    currentUser,
    posts,
    stories,
    ugcRulesAccepted,
    toggleLike,
    toggleSave,
    votePoll,
    addComment,
    createPost,
    isPostLiked,
    isPostSaved,
    syncError,
  } = useFeed();
  const {
    profiles,
    acceptedFriendships,
    incomingPending,
    getRelationshipWith,
    sendRequest,
    acceptRequest,
  } = useFriendRequests();
  const {
    acceptUgcRules,
    blockCommunityUser,
    reportCommunityContent,
  } = useWellness();

  const [inboxVisible, setInboxVisible] = useState(false);
  const [activeChatFriendshipId, setActiveChatFriendshipId] = useState(null);
  const [activeChatPartner, setActiveChatPartner] = useState(null);

  const [selectedStory, setSelectedStory] = useState(null);

  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostType, setNewPostType] = useState('WIN');
  const [newPostTag, setNewPostTag] = useState('Wellness Win');

  const [ugcModalVisible, setUgcModalVisible] = useState(false);
  const [pendingActionAfterRules, setPendingActionAfterRules] = useState(null);

  const [reportModalTarget, setReportModalTarget] = useState(null);
  const [selectedReportReason, setSelectedReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [feedNotice, setFeedNotice] = useState(null);

  const [commentDrafts, setCommentDrafts] = useState({});
  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState(null);
  // which post has its "..." menu (report / block) open
  const [menuPostId, setMenuPostId] = useState(null);

  // people for the round photo row: my connections first, then everyone else
  const storyPeople = [];
  const seenIds = new Set([currentUser.id]);
  for (const person of [
    ...acceptedFriendships.map((fr) => (fr.sender_id === currentUser.id ? fr.receiver : fr.sender)),
    ...profiles,
  ]) {
    if (person && !seenIds.has(person.id)) {
      seenIds.add(person.id);
      storyPeople.push(person);
    }
  }

  // double-tap a post to cheer it (a big heart pops up)
  const lastTapRef = useRef({ id: null, at: 0 });
  const [burstPostId, setBurstPostId] = useState(null);
  const handlePostTap = async (post) => {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last.id === post.id && now - last.at < 300) {
      lastTapRef.current = { id: null, at: 0 };
      if (!isPostLiked(post.id)) toggleLike(post.id); // double-tap only adds, never removes
      setBurstPostId(post.id);
      setTimeout(() => setBurstPostId((prev) => (prev === post.id ? null : prev)), 750);
      await triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
    } else {
      lastTapRef.current = { id: post.id, at: now };
    }
  };

  const showNotice = (msg) => {
    setFeedNotice(msg);
    setTimeout(() => setFeedNotice((prev) => (prev === msg ? null : prev)), 3500);
  };

  // show server errors (like being offline)
  useEffect(() => {
    if (syncError?.message) showNotice(syncError.message);
  }, [syncError?.at]);

  const ensureUgcRulesAccepted = (onAccepted) => {
    if (ugcRulesAccepted) {
      onAccepted();
      return;
    }
    setPendingActionAfterRules(() => onAccepted);
    setUgcModalVisible(true);
  };

  const handleConnectButton = async (author) => {
    const rel = getRelationshipWith(author.id);
    if (rel.status === 'ACCEPTED' && rel.record) {
      await triggerHapticSelection();
      setActiveChatFriendshipId(rel.record.id);
      setActiveChatPartner(author);
      return;
    }
    if (rel.status === 'PENDING_INCOMING' && rel.record) {
      await triggerHapticNotification(Haptics.NotificationFeedbackType.Success);
      const accepted = acceptRequest(rel.record.id);
      if (accepted) {
        setActiveChatFriendshipId(accepted.id);
        setActiveChatPartner(author);
      }
      return;
    }
    if (rel.status === 'NONE') {
      await triggerHapticImpact(Haptics.ImpactFeedbackStyle.Medium);
      sendRequest(author.id);
      return;
    }
    setInboxVisible(true);
  };

  const handlePublishPost = async () => {
    if (!newPostContent.trim()) {
      showNotice('Write something first');
      return;
    }
    const res = createPost(newPostContent, newPostType, newPostTag);
    if (res && !res.ok) {
      if (res.requiresUgcAcceptance) {
        setCreateModalVisible(false);
        setUgcModalVisible(true);
        return;
      }
      showNotice(res.error || 'Could not publish post.');
      return;
    }
    await triggerHapticNotification(Haptics.NotificationFeedbackType.Success);
    setNewPostContent('');
    setCreateModalVisible(false);
    showNotice('Posted!');
  };

  const handleConfirmReport = async () => {
    if (!reportModalTarget) return;
    await triggerHapticNotification(Haptics.NotificationFeedbackType.Success);
    reportCommunityContent({
      targetId: reportModalTarget.id,
      targetType: 'POST',
      authorId: reportModalTarget.author.id,
      authorName: reportModalTarget.author.full_name,
      reason: selectedReportReason,
      details: reportDetails,
    });
    setReportModalTarget(null);
    setReportDetails('');
    showNotice('Reported and hidden');
  };

  const handleBlockAuthor = async (author) => {
    await triggerHapticNotification(Haptics.NotificationFeedbackType.Warning);
    blockCommunityUser(author.id, author.full_name);
    showNotice(`Blocked ${author.full_name} · undo in ⚙️ Settings > Blocked`);
  };

  return (
    <View style={styles.screen}>
      <View style={styles.feedTopBar}>
        <Text style={styles.feedTitle}>Feed</Text>
        <View style={styles.feedTopActions}>
          <TouchableOpacity
            style={styles.feedIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Share a new post"
            onPress={async () => {
              await triggerHapticSelection();
              ensureUgcRulesAccepted(() => setCreateModalVisible(true));
            }}
          >
            <Icon name="plus" size={26} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.feedIconBtn}
            accessibilityRole="button"
            accessibilityLabel={`Connection requests and messages, ${incomingPending.length} pending`}
            onPress={async () => {
              await triggerHapticSelection();
              setInboxVisible(true);
            }}
          >
            <Icon name="send" size={24} color={colors.textPrimary} />
            {incomingPending.length > 0 && (
              <LinearGradient colors={colors.gradients.primaryButton} style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{incomingPending.length}</Text>
              </LinearGradient>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.scrollContent}>
        {feedNotice && (
          <View style={styles.noticeBanner} accessibilityRole="alert">
            <Text style={styles.noticeText}>{feedNotice}</Text>
          </View>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storiesRow}>
          <TouchableOpacity
            style={styles.storyItem}
            accessibilityRole="button"
            accessibilityLabel="Share a new post"
            onPress={() => ensureUgcRulesAccepted(() => setCreateModalVisible(true))}
            activeOpacity={0.85}
          >
            <View>
              <Avatar name={currentUser.full_name} photoUrl={currentUser.photo_url} size={68} ring="seen" />
              <LinearGradient colors={colors.gradients.primaryButton} style={styles.storyPlus}>
                <Icon name="plus" size={13} color="#FFFFFF" />
              </LinearGradient>
            </View>
            <Text style={styles.storyName} numberOfLines={1}>Your post</Text>
          </TouchableOpacity>

          {stories.map((story) => (
            <TouchableOpacity
              key={story.id}
              style={styles.storyItem}
              accessibilityRole="button"
              accessibilityLabel={`View demo highlight from ${story.profile.full_name}: ${story.headline}`}
              onPress={async () => {
                await triggerHapticSelection();
                setSelectedStory(story);
              }}
              activeOpacity={0.85}
            >
              <Avatar name={story.profile.full_name} photoUrl={story.profile.photo_url} size={68} ring="story" />
              <Text style={styles.storyName} numberOfLines={1}>{story.profile.full_name.split(' ')[0]}</Text>
              <Text style={styles.storyDemoBadge}>DEMO</Text>
            </TouchableOpacity>
          ))}

          {storyPeople.slice(0, 15).map((person) => {
            const rel = getRelationshipWith(person.id);
            return (
              <TouchableOpacity
                key={person.id}
                style={styles.storyItem}
                accessibilityRole="button"
                accessibilityLabel={`${person.full_name}: ${rel.status === 'ACCEPTED' ? 'open chat' : 'connect'}`}
                onPress={() => handleConnectButton(person)}
                activeOpacity={0.85}
              >
                <Avatar name={person.full_name} photoUrl={person.photo_url} size={68} ring={rel.status === 'ACCEPTED' ? 'story' : 'seen'} />
                <Text style={styles.storyName} numberOfLines={1}>{person.full_name.split(' ')[0]}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <View style={styles.feedDivider} />

        {posts.length === 0 && (
          <View style={styles.emptyFeed}>
            <Avatar name={currentUser.full_name} photoUrl={currentUser.photo_url} size={72} ring="story" />
            <Text style={styles.emptyFeedTitle}>No posts yet</Text>
            <Text style={styles.emptyFeedBody}>Tap + to share a win 🎉</Text>
          </View>
        )}

        {posts.map((post, index) => {
          const liked = isPostLiked(post.id);
          const saved = isPostSaved(post.id);
          const rel = getRelationshipWith(post.author.id);
          const isDemoPost = post.is_demo !== false;
          const isMine = post.author.id === currentUser.id;
          const showAllComments = expandedCommentsPostId === post.id;
          const visibleComments = showAllComments ? post.comments_preview : post.comments_preview.slice(-2);

          let connectLabel = 'Connect';
          if (rel.status === 'PENDING_OUTGOING') connectLabel = 'Requested';
          else if (rel.status === 'PENDING_INCOMING') connectLabel = 'Accept';
          else if (rel.status === 'ACCEPTED') connectLabel = 'Message';

          return (
            <React.Fragment key={post.id}>
              {index === 2 && (
                <CrossCompanyCarousel
                  onOpenChatWithFriendship={(fId, partner) => {
                    setActiveChatFriendshipId(fId);
                    setActiveChatPartner(partner);
                  }}
                  onOpenRequestsInbox={() => setInboxVisible(true)}
                />
              )}

              <View style={styles.post}>
                <View style={styles.postHeader}>
                  <Avatar
                    name={post.author.full_name}
                    photoUrl={post.author.photo_url}
                    size={38}
                    ring={rel.status === 'ACCEPTED' || isMine ? 'story' : 'none'}
                  />
                  <View style={styles.postHeaderText}>
                    <View style={styles.authorNameRow}>
                      <Text style={styles.authorName} numberOfLines={1}>{post.author.full_name}</Text>
                      {isDemoPost ? (
                        <Text style={styles.authorTag}>· Demo</Text>
                      ) : isMine ? (
                        <Text style={styles.authorTag}>· You</Text>
                      ) : null}
                    </View>
                    <Text style={styles.authorSub} numberOfLines={1}>
                      {[post.author.company_name, post.author.role_title].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {!isMine && rel.status !== 'ACCEPTED' && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${connectLabel} with ${post.author.full_name}`}
                      onPress={() => handleConnectButton(post.author)}
                      style={styles.connectTextBtn}
                    >
                      <Text style={[styles.connectText, rel.status === 'PENDING_OUTGOING' && styles.connectTextMuted]}>
                        {connectLabel}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {!isMine && (
                    <TouchableOpacity
                      style={styles.moreBtn}
                      accessibilityRole="button"
                      accessibilityLabel="More options"
                      onPress={() => setMenuPostId((prev) => (prev === post.id ? null : post.id))}
                    >
                      <Icon name="more" size={20} color={colors.textPrimary} />
                    </TouchableOpacity>
                  )}
                </View>

                {menuPostId === post.id && (
                  <View style={styles.postMenu}>
                    {rel.status === 'ACCEPTED' && (
                      <TouchableOpacity style={styles.postMenuItem} onPress={() => { setMenuPostId(null); handleConnectButton(post.author); }} accessibilityRole="button">
                        <Text style={styles.postMenuText}>Message {post.author.full_name.split(' ')[0]}</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={styles.postMenuItem}
                      accessibilityRole="button"
                      accessibilityLabel={`Report post by ${post.author.full_name}`}
                      onPress={async () => {
                        setMenuPostId(null);
                        await triggerHapticSelection();
                        setReportModalTarget(post);
                      }}
                    >
                      <Text style={[styles.postMenuText, styles.postMenuDanger]}>Report post</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.postMenuItem}
                      accessibilityRole="button"
                      accessibilityLabel={`Block ${post.author.full_name}`}
                      onPress={() => {
                        setMenuPostId(null);
                        handleBlockAuthor(post.author);
                      }}
                    >
                      <Text style={[styles.postMenuText, styles.postMenuDanger]}>Block {post.author.full_name.split(' ')[0]}</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {isTilePost(post) ? (
                  <Pressable
                    onPress={() => handlePostTap(post)}
                    accessibilityHint="Double-tap to cheer"
                  >
                    <LinearGradient colors={tileGradientFor(post.id)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.postTile}>
                      <Text style={styles.postTileTag}>#{post.topic_tag}</Text>
                      <Text style={styles.postTileText}>{post.content}</Text>
                      {burstPostId === post.id && (
                        <View style={styles.heartBurst} pointerEvents="none">
                          <Icon name="heartFilled" size={96} color="#FFFFFF" />
                        </View>
                      )}
                    </LinearGradient>
                  </Pressable>
                ) : post.post_type === 'POLL' && post.poll_options ? (
                  <View style={styles.pollBox}>
                    <Text style={styles.pollQuestion}>{post.content}</Text>
                    {post.poll_options.map((opt) => {
                      const totalVotes = post.poll_options.reduce((acc, item) => acc + item.votes, 0);
                      const pct = Math.round((opt.votes / Math.max(1, totalVotes)) * 100);
                      const isVoted = post.voted_option_id === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          style={[styles.pollOption, isVoted && styles.pollOptionVoted]}
                          accessibilityRole="button"
                          accessibilityLabel={`Vote for ${opt.label}, ${pct}%`}
                          onPress={async () => {
                            await triggerHapticSelection();
                            votePoll(post.id, opt.id);
                          }}
                        >
                          <View style={[styles.pollFill, { width: `${pct}%` }]} />
                          <Text style={[styles.pollOptionLabel, isVoted && styles.pollOptionLabelVoted]}>{opt.label}</Text>
                          <Text style={styles.pollOptionPct}>{pct}%</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.actionIcon}
                    accessibilityRole="button"
                    accessibilityLabel={liked ? 'Remove cheer' : 'Cheer this post'}
                    onPress={async () => {
                      await triggerHapticImpact(Haptics.ImpactFeedbackStyle.Light);
                      toggleLike(post.id);
                    }}
                  >
                    <Icon name={liked ? 'heartFilled' : 'heart'} size={26} color={liked ? colors.accent : colors.textPrimary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionIcon}
                    accessibilityRole="button"
                    accessibilityLabel="Show replies"
                    onPress={() => setExpandedCommentsPostId((prev) => (prev === post.id ? null : post.id))}
                  >
                    <Icon name="comment" size={25} color={colors.textPrimary} />
                  </TouchableOpacity>
                  {!isMine && (
                    <TouchableOpacity
                      style={styles.actionIcon}
                      accessibilityRole="button"
                      accessibilityLabel={rel.status === 'ACCEPTED' ? 'Send a message' : 'Connect with the author'}
                      onPress={() => handleConnectButton(post.author)}
                    >
                      <Icon name="send" size={23} color={colors.textPrimary} />
                    </TouchableOpacity>
                  )}
                  <View style={{ flex: 1 }} />
                  <TouchableOpacity
                    style={styles.actionIcon}
                    accessibilityRole="button"
                    accessibilityLabel={saved ? 'Remove from saved' : 'Save post'}
                    onPress={async () => {
                      await triggerHapticSelection();
                      toggleSave(post.id);
                    }}
                  >
                    <Icon name={saved ? 'bookmarkFilled' : 'bookmark'} size={24} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.cheerCount}>
                  {post.likes_count} {post.likes_count === 1 ? 'cheer' : 'cheers'}
                </Text>

                {!isTilePost(post) && post.post_type !== 'POLL' && (
                  <Pressable onPress={() => handlePostTap(post)} accessibilityHint="Double-tap to cheer">
                    <Text style={styles.caption}>
                      <Text style={styles.captionName}>{post.author.full_name} </Text>
                      {post.content}
                    </Text>
                    {burstPostId === post.id && (
                      <View style={styles.heartBurst} pointerEvents="none">
                        <Icon name="heartFilled" size={64} color={colors.accent} />
                      </View>
                    )}
                  </Pressable>
                )}

                {post.comments_count > 2 && !showAllComments && (
                  <TouchableOpacity onPress={() => setExpandedCommentsPostId(post.id)} accessibilityRole="button">
                    <Text style={styles.viewAll}>View all {post.comments_count} replies</Text>
                  </TouchableOpacity>
                )}
                {visibleComments.map((c) => (
                  <View key={c.id} style={styles.commentRow}>
                    <Avatar name={c.author_name} photoUrl={c.author_photo_url} size={22} />
                    <Text style={styles.commentText}>
                      <Text style={styles.captionName}>{c.author_name} </Text>
                      {c.text}
                    </Text>
                  </View>
                ))}

                <Text style={styles.postTime}>{formatRelativeTime(post.created_at)}</Text>

                {showAllComments && (
                  <View style={styles.commentInputRow}>
                    <Avatar name={currentUser.full_name} photoUrl={currentUser.photo_url} size={28} />
                    <TextInput
                      style={styles.commentInput}
                      value={commentDrafts[post.id] || ''}
                      onChangeText={(txt) => setCommentDrafts((prev) => ({ ...prev, [post.id]: txt }))}
                      placeholder="Add a kind reply"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="Write a reply"
                    />
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Send reply"
                      disabled={!commentDrafts[post.id]?.trim()}
                      onPress={async () => {
                        const txt = commentDrafts[post.id];
                        if (!txt?.trim()) return;
                        await triggerHapticSelection();
                        ensureUgcRulesAccepted(() => {
                          const res = addComment(post.id, txt);
                          if (res && !res.ok) {
                            showNotice(res.error);
                            return;
                          }
                          setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
                        });
                      }}
                    >
                      <Text style={[styles.commentPost, !commentDrafts[post.id]?.trim() && styles.commentPostDisabled]}>Post</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </React.Fragment>
          );
        })}

        {posts.length > 0 && (
          <View style={styles.caughtUp}>
            <LinearGradient colors={colors.gradients.brand} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={styles.caughtUpRing}>
              <View style={styles.caughtUpInner}>
                <Icon name="check" size={30} color={colors.accent} />
              </View>
            </LinearGradient>
            <Text style={styles.caughtUpTitle}>You're all caught up</Text>
            <Text style={styles.caughtUpBody}>💧 Time for water or a stretch?</Text>
          </View>
        )}
      </View>

      <RequestsInboxModal
        visible={inboxVisible}
        onClose={() => setInboxVisible(false)}
        onOpenChat={(friendshipId, partner) => {
          setActiveChatFriendshipId(friendshipId);
          setActiveChatPartner(partner);
        }}
      />

      <ChatRoomScreen
        visible={activeChatFriendshipId !== null}
        friendshipId={activeChatFriendshipId}
        partner={activeChatPartner}
        onClose={() => setActiveChatFriendshipId(null)}
      />

      <Modal
        visible={selectedStory !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedStory(null)}
      >
        <View style={styles.modalBackdrop}>
          {selectedStory && (
            <View style={styles.storyModalCard}>
              <View style={styles.storyModalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.storyModalBadge}>
                    DEMO HIGHLIGHT · SAMPLE PROFILE
                  </Text>
                  <Text style={styles.storyModalAuthor}>
                    {selectedStory.profile.full_name} ·{' '}
                    {selectedStory.profile.company_name}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.closeIconBtn}
                  onPress={() => setSelectedStory(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close highlight"
                >
                  <Text style={styles.storyCloseText}>✕</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.storyModalHeadline}>
                {selectedStory.headline}
              </Text>
              <Text style={styles.storyModalBody}>
                {selectedStory.media_caption}
              </Text>
              <TouchableOpacity
                style={styles.storyConnectBtn}
                accessibilityRole="button"
                accessibilityLabel={`Connect with ${selectedStory.profile.full_name}`}
                onPress={() => {
                  const author = selectedStory.profile;
                  setSelectedStory(null);
                  handleConnectButton(author);
                }}
              >
                <Text style={styles.storyConnectBtnText}>
                  Connect with {selectedStory.profile.full_name.split(' ')[0]}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </Modal>

      <Modal
        visible={ugcModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setUgcModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.createModalCard}>
            <Text style={[styles.createModalTitle, { marginTop: 4 }]}>House rules</Text>
            <View style={styles.ugcBulletBox}>
              <Text style={styles.ugcBulletItem}>🤝 Be kind. No bullying.</Text>
              <Text style={styles.ugcBulletItem}>🔒 Keep work and health info private.</Text>
              <Text style={styles.ugcBulletItem}>🩺 No medical advice or spam.</Text>
              <Text style={styles.ugcBulletItem}>🚩 Report or block anytime.</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity
                style={styles.cancelSecondaryBtn}
                onPress={() => {
                  setUgcModalVisible(false);
                  setPendingActionAfterRules(null);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.cancelSecondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.publishBtn, { flex: 1.4, marginTop: 0 }]}
                onPress={async () => {
                  await triggerHapticNotification(
                    Haptics.NotificationFeedbackType.Success
                  );
                  acceptUgcRules();
                  setUgcModalVisible(false);
                  if (pendingActionAfterRules) {
                    const fn = pendingActionAfterRules;
                    setPendingActionAfterRules(null);
                    fn();
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="Accept community guidelines"
              >
                <Text style={styles.publishBtnText}>I agree</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={reportModalTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReportModalTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.createModalCard}>
            <View style={styles.storyModalHeader}>
              <Text style={styles.createModalTitle}>🚩 Report</Text>
              <TouchableOpacity
                style={styles.closeIconBtn}
                onPress={() => setReportModalTarget(null)}
                accessibilityRole="button"
                accessibilityLabel="Close report modal"
              >
                <Text style={styles.storyCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.ugcRulesParagraph}>Why? (It gets hidden right away.)</Text>

            <View style={{ gap: 8, marginVertical: 10 }}>
              {REPORT_REASONS.map((reason) => {
                const active = selectedReportReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    style={[
                      styles.pollOptionBtn,
                      active && styles.pollOptionBtnVoted,
                    ]}
                    onPress={() => setSelectedReportReason(reason)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.pollOptionLabel}>
                      {active ? '● ' : '○ '}
                      {REPORT_REASON_LABELS[reason] || reason}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TextInput
              style={[styles.createInput, { minHeight: 60 }]}
              value={reportDetails}
              onChangeText={setReportDetails}
              multiline
              placeholder="More info (optional)"
              placeholderTextColor={colors.textMuted}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity
                style={styles.cancelSecondaryBtn}
                onPress={() => setReportModalTarget(null)}
                accessibilityRole="button"
              >
                <Text style={styles.cancelSecondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.publishBtn, { flex: 1.4, marginTop: 0 }]}
                onPress={handleConfirmReport}
                accessibilityRole="button"
                accessibilityLabel="Submit content report"
              >
                <Text style={styles.publishBtnText}>Report</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={createModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.createModalCard}>
            <View style={styles.storyModalHeader}>
              <Text style={styles.createModalTitle}>New post</Text>
              <TouchableOpacity
                style={styles.closeIconBtn}
                onPress={() => setCreateModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close share update modal"
              >
                <Text style={styles.storyCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.postTypeRow}>
              {[
                { key: 'WIN', label: '🎉 Win' },
                { key: 'UPDATE', label: '📝 Update' },
                { key: 'HOT_TAKE', label: '💡 Tip' },
              ].map((pt) => {
                const active = newPostType === pt.key;
                return (
                  <TouchableOpacity
                    key={pt.key}
                    style={[
                      styles.postTypeChip,
                      active && styles.postTypeChipActive,
                    ]}
                    onPress={() => setNewPostType(pt.key)}
                  >
                    <Text
                      style={[
                        styles.postTypeChipText,
                        active && styles.postTypeChipTextActive,
                      ]}
                    >
                      {pt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TextInput
              style={styles.createInput}
              value={newPostTag}
              onChangeText={setNewPostTag}
              placeholder="# Topic (e.g. Walking)"
              placeholderTextColor={colors.textMuted}
            />

            <TextInput
              style={[styles.createInput, { minHeight: 84, marginTop: 8 }]}
              value={newPostContent}
              onChangeText={setNewPostContent}
              multiline
              placeholder="What's your win today?"
              placeholderTextColor={colors.textMuted}
            />

            <TouchableOpacity
              onPress={handlePublishPost}
              style={styles.publishBtn}
              accessibilityRole="button"
              accessibilityLabel="Publish update to feed"
            >
              <Text style={styles.publishBtnText}>Publish Update</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  feedTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 4,
  },
  feedTitle: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.6,
    color: colors.textPrimary,
  },
  feedTopActions: {
    flexDirection: 'row',
    gap: 4,
  },
  feedIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadge: {
    position: 'absolute',
    top: 4,
    right: 2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  countBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  storyPlus: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#DBDBE3',
    marginBottom: 6,
  },
  emptyFeed: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 30,
    gap: 8,
  },
  emptyFeedTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 6,
  },
  emptyFeedBody: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  post: {
    paddingBottom: 18,
  },
  postHeaderText: {
    flex: 1,
    marginLeft: 10,
  },
  authorTag: {
    fontSize: 13,
    color: colors.textMuted,
    marginLeft: 4,
  },
  authorSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  connectTextBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  connectText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.link,
  },
  connectTextMuted: {
    color: colors.textMuted,
  },
  moreBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postMenu: {
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 14,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  postMenuItem: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  postMenuText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  postMenuDanger: {
    color: colors.danger,
  },
  heartBurst: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postTile: {
    aspectRatio: 1,
    width: '100%',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  postTileTag: {
    position: 'absolute',
    top: 18,
    left: 20,
    fontSize: 12,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.85)',
    letterSpacing: 0.4,
  },
  postTileText: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  pollQuestion: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  pollOption: {
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  pollOptionVoted: {
    borderColor: colors.primaryGlow,
  },
  pollFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: colors.primarySoftBg,
  },
  pollOptionLabelVoted: {
    fontWeight: '800',
    color: colors.primaryGlow,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingTop: 4,
  },
  actionIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cheerCount: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    paddingHorizontal: 14,
  },
  caption: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  captionName: {
    fontWeight: '800',
    color: colors.textPrimary,
  },
  viewAll: {
    fontSize: 14,
    color: colors.textMuted,
    paddingHorizontal: 14,
    marginTop: 6,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 14,
    marginTop: 6,
  },
  commentText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  postTime: {
    fontSize: 11,
    color: colors.textMuted,
    paddingHorizontal: 14,
    marginTop: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  commentPost: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.link,
    paddingHorizontal: 6,
  },
  commentPostDisabled: {
    opacity: 0.4,
  },
  caughtUp: {
    alignItems: 'center',
    paddingVertical: 34,
    paddingHorizontal: 30,
  },
  caughtUpRing: {
    width: 74,
    height: 74,
    borderRadius: 37,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  caughtUpInner: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  screen: {
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    paddingBottom: 8,
  },
  noticeBanner: {
    backgroundColor: colors.primarySoftBg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginHorizontal: 14,
    marginBottom: 8,
  },
  noticeText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  storiesRow: {
    gap: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  storyItem: {
    alignItems: 'center',
    width: 74,
  },
  storyDemoBadge: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  storyName: {
    fontSize: 12,
    color: colors.textPrimary,
    marginTop: 5,
    maxWidth: 74,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  authorName: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  pollBox: {
    paddingHorizontal: 14,
    paddingTop: 4,
  },
  pollOptionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  pollOptionBtnVoted: {
    borderColor: colors.primary,
    backgroundColor: '#ECE3FB',
  },
  pollOptionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
    paddingRight: 8,
  },
  pollOptionPct: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  commentInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    marginTop: 10,
  },
  commentInput: {
    flex: 1,
    minHeight: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingHorizontal: 14,
    fontSize: 14,
    color: colors.textPrimary,
    backgroundColor: colors.backgroundElevated,
  },
  caughtUpTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  caughtUpBody: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 30, 27, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  storyModalCard: {
    width: '100%',
    maxWidth: 370,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  storyModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    gap: 10,
  },
  storyModalBadge: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.6,
  },
  storyModalAuthor: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  closeIconBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#EEEEF2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyCloseText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  storyModalHeadline: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  storyModalBody: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: 18,
  },
  storyConnectBtn: {
    backgroundColor: colors.primary,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyConnectBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  createModalCard: {
    width: '100%',
    maxWidth: 390,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  createModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  ugcRulesParagraph: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
    marginTop: 6,
  },
  ugcBulletBox: {
    backgroundColor: '#F9F9FB',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginTop: 10,
    gap: 6,
  },
  ugcBulletItem: {
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 17,
  },
  cancelSecondaryBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: '#EBEBEF',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  postTypeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  postTypeChip: {
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: '#F9F9FB',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  postTypeChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  postTypeChipText: {
    color: colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  postTypeChipTextActive: {
    color: '#FFFFFF',
  },
  createInput: {
    backgroundColor: '#F9F9FB',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
    fontSize: 13,
    color: colors.textPrimary,
  },
  publishBtn: {
    backgroundColor: colors.primary,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  publishBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
