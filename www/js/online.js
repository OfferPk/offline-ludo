/* Optional Supabase account and room-lobby client. Offline game/save code is deliberately separate. */
(function () {
  'use strict';

  var config = window.CROSSFOUR_SUPABASE_CONFIG || {};
  var home = document.getElementById('home');
  var screen = document.getElementById('online');
  var statusLine = document.getElementById('online-status');
  var authPanel = document.getElementById('online-auth-panel');
  var recoveryPanel = document.getElementById('online-recovery-panel');
  var accountPanel = document.getElementById('online-account-panel');
  var roomPanel = document.getElementById('online-room-panel');
  var currentRoomId = sessionStorage.getItem('crossfour.online.room') || '';
  var currentRoom = null;
  var readyRequestRoomId = '';
  var currentUser = null;
  var authRequestInFlight = false;
  var creatingClassicNextRoom = false;
  var profileNameDraftUserId = '';
  var profileNameDraftValue = '';
  var pendingMatchAction = null;
  var selectedChessSquare = -1;
  var selectedChessMoves = [];
  var pendingChessPromotion = null;
  var pendingChessDrawClaim = null;
  var chessPlayViewDismissed = false;
  var classicPlayViewDismissed = false;
  var chessMoveHistoryCache = { roomId: '', version: null, rows: [], captures: [] };
  var chessReviewCache = { roomId: '', version: null, timeline: null };
  var chessReviewIndex = null;
  var chessAnnouncementRoomId = '';
  var chessAnnouncementVersion = null;
  var chessAnnouncementState = null;
  var chessAnnouncementDrawOffer = null;
  var capacityBeforeChess = '2';
  var recoveryMode = false;
  var roomChannel = null;
  var botSeatChannel = null;
  var roomChatChannel = null;
  var roomChatPending = [];
  var roomChatSeen = Object.create(null);
  var roomChatSending = false;
  var guestChessBusy = false;
  var roomChannelStatus = 'idle';
  var roomDisconnectKey = '';
  var roomDisconnectPromise = null;
  var roomRecoveryAttemptKey = '';
  var roomRecoveryAttempt = null;
  var roomConnectionState = 'idle';
  var roomRefreshSequence = 0;
  var createRoomInFlight = false;
  var joinRoomInFlight = false;
  var roomRestoreSequence = 0;
  var roomRestorePromise = null;
  var multiGraceExpiryTimer = null;
  var multiGraceExpiryKey = '';
  var multiGraceExpiryInFlightKey = '';
  var multiGraceRetryKey = '';
  var multiGraceRetryAt = 0;
  var roomRestoreUserId = '';
  var roomRestoreRoomId = '';
  var walletChannel = null;
  var profileChannel = null;
  var historyChannel = null;
  var accountRefreshSequence = 0;
  var HISTORY_PAGE_SIZE = 10;
  var historyRows = [];
  var historyHasMore = false;
  var historyLoadingMore = false;
  var historyRefreshPending = false;
  var historyRequestSequence = 0;
  var historyOpponentLabels = Object.create(null);
  var client = null;
  var onlineStakesEnabled = false;
  var onlineChampionshipsEnabled = false;
  var onlineChampionship = null;
  var onlineChampionshipBusy = false;
  var onlineChampionshipSequence = 0;
  var startRoomRequestRoomId = '';
  var classicTurnCue = window.OnlineClassicTurnCue ? window.OnlineClassicTurnCue.create(function () {
    if (window.SFX && typeof window.SFX.turn === 'function') window.SFX.turn();
  }) : null;
  var sdkLoading = null;
  var staleRoomCleanupPromise = null;
  var nativeCallbackConfigured = false;
  var authSessionGeneration = 0;
  var staleRoomJoinResult = Object.freeze({});
  var pendingInvite = new URLSearchParams(window.location.search).get('room') || sessionStorage.getItem('crossfour.online.pending-invite') || '';
  var handlingPendingInvite = false;
  var pendingInviteAttemptUserId = '';
  var onlineChatChoices = ['Good luck!', 'Nice move!', 'Oops!', 'So close!', 'Well played!', "Let's go!", 'Not again…', 'Your turn!', ':smile', ':laugh', ':wow', ':sad', ':angry', ':cool', ':think', ':love'];
  if (pendingInvite) sessionStorage.setItem('crossfour.online.pending-invite', pendingInvite);
  try { pendingMatchAction = JSON.parse(sessionStorage.getItem('crossfour.online.pending-match-action') || 'null'); } catch (_) { pendingMatchAction = null; }

  function $(id) { return document.getElementById(id); }
  function isNative() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }
  function plugin(name) {
    return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name];
  }
  function isConfigured() {
    return typeof config.url === 'string' && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url) &&
      typeof config.publishableKey === 'string' && config.publishableKey.length > 20 &&
      config.publishableKey.indexOf('YOUR_') !== 0;
  }
  function emailPasswordEnabled() { return config.emailPasswordEnabled === true; }
  function anonymousChessEnabled() { return config.anonymousChessEnabled === true; }
  function onlineQuickChatEnabled() { return config.onlineQuickChatEnabled === true; }
  function quickChatUnavailable(error) {
    return /PGRST202|PGRST205|42P01|42883|schema cache|Could not find the (?:function|table)/i
      .test(String(error && error.code || '') + ' ' + errorText(error));
  }
  function isAnonymousUser(user) { return !!((user || currentUser) && (user || currentUser).is_anonymous === true); }
  function guestChessUnavailable(error) {
    return /PGRST202|PGRST205|42P01|42883|schema cache|Could not find the (?:function|table)|anonymous.*(?:disabled|not enabled)|signups? not allowed/i
      .test(String(error && error.code || '') + ' ' + errorText(error));
  }
  function renderGuestChessControls() {
    var anonymous = isAnonymousUser();
    var inRoom = !!currentRoomId;
    var controls = $('online-guest-room-controls');
    if (!controls) return;
    controls.classList.toggle('hidden', !anonymous || !!recoveryMode);
    $('online-guest-create-room').classList.toggle('hidden', !anonymous || inRoom || !!recoveryMode);
    $('online-guest-exit').classList.toggle('hidden', inRoom);
    $('online-guest-takeover-control').classList.toggle('hidden',
      !anonymousChessEnabled() || !currentUser || inRoom || !!recoveryMode || !(anonymous || chessModeSelected()));
    $('online-leave-room').textContent = anonymous ? 'Exit guest game' : 'Leave room';
  }
  function authRedirectUrl() {
    return isNative() ? 'com.offerpk.offlineludo://auth-callback' : window.location.origin + window.location.pathname;
  }
  function announce(message, isError) {
    if (!statusLine) return;
    statusLine.textContent = message;
    statusLine.classList.toggle('is-error', !!isError);
  }
  function inviteFeedback(message) {
    var line = $('online-invite-feedback');
    if (line) line.textContent = message;
  }
  function setInviteActionBusy(busy, activeAction) {
    [['online-share-invite', 'share', 'Share invite', 'Sharing…'], ['online-copy-invite', 'copy', 'Copy link', 'Copying…']]
      .forEach(function (entry) {
        var button = $(entry[0]);
        if (!button) return;
        button.disabled = !!busy || !(currentRoom && currentRoom.status === 'waiting' && currentRoom.inviteCode);
        button.setAttribute('aria-busy', String(!!busy && activeAction === entry[1]));
        button.textContent = busy && activeAction === entry[1] ? entry[3] : entry[2];
      });
  }
  function makeInviteUrl() {
    var url = new URL(isNative() ? 'https://offerpk.github.io/offline-ludo/' : window.location.href);
    url.search = '?room=' + encodeURIComponent(currentRoom.inviteCode);
    url.hash = '';
    return url.toString();
  }
  function legacyCopyText(text) {
    var field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.setAttribute('aria-hidden', 'true');
    field.style.position = 'fixed';
    field.style.left = '-9999px';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.focus();
    field.select();
    field.setSelectionRange(0, field.value.length);
    var copied = false;
    try { copied = typeof document.execCommand === 'function' && document.execCommand('copy'); } catch (_) { copied = false; }
    field.remove();
    return copied;
  }
  function copyInviteText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        return Promise.resolve(navigator.clipboard.writeText(text)).then(function () { return true; }, function () { return legacyCopyText(text); });
      } catch (_) {}
    }
    return Promise.resolve(legacyCopyText(text));
  }
  function reportInviteCopy(copied, prefix) {
    if (copied) {
      inviteFeedback((prefix || '') + 'Invite link copied. Send it to a friend to join this table.');
      return;
    }
    var code = $('online-invite-code');
    code.focus();
    code.select();
    inviteFeedback('Could not copy the link. The invite code is selected; copy it and send it to your friend.');
  }
  function copyInviteLink() {
    if (!currentRoom || currentRoom.status !== 'waiting' || !currentRoom.inviteCode) return;
    var link = makeInviteUrl();
    setInviteActionBusy(true, 'copy');
    inviteFeedback('Copying invite link…');
    copyInviteText(link).then(function (copied) { reportInviteCopy(copied); })
      .catch(function () { reportInviteCopy(false); })
      .finally(function () { setInviteActionBusy(false, ''); });
  }
  function shareInvite() {
    if (!currentRoom || currentRoom.status !== 'waiting' || !currentRoom.inviteCode) return;
    var link = makeInviteUrl();
    var code = currentRoom.inviteCode;
    var shareData = { title: 'Join my Online Ludo table', text: 'Join my Online Ludo table. You can also enter invite code ' + code + '.', url: link };
    setInviteActionBusy(true, 'share');
    if (typeof navigator.share !== 'function') {
      inviteFeedback('Native sharing is unavailable. Copying the invite link…');
      copyInviteText(link).then(function (copied) { reportInviteCopy(copied, copied ? 'Native sharing is unavailable. ' : ''); })
        .catch(function () { reportInviteCopy(false); })
        .finally(function () { setInviteActionBusy(false, ''); });
      return;
    }
    inviteFeedback('Opening share options…');
    var request;
    try { request = navigator.share(shareData); } catch (error) { request = Promise.reject(error); }
    Promise.resolve(request).then(function () {
      inviteFeedback('Invite shared. Send it to a friend to join this table.');
    }).catch(function (error) {
      if (error && error.name === 'AbortError') {
        inviteFeedback('Share cancelled. Your invite code is still available below.');
        return;
      }
      return copyInviteText(link).then(function (copied) { reportInviteCopy(copied, copied ? 'Native sharing failed. ' : ''); });
    }).catch(function () {
      reportInviteCopy(false);
    }).finally(function () { setInviteActionBusy(false, ''); });
  }
  function errorText(error) {
    var message = error && typeof error.message === 'string' ? error.message : '';
    return message || 'The request could not be completed. Please try again.';
  }
  function rpcObject(data) {
    return Array.isArray(data) ? (data[0] || {}) : (data || {});
  }
  function modeLabel(mode) {
    return mode === 'ludo_chess' ? 'Ludo Chess' : String(mode || 'classic').charAt(0).toUpperCase() + String(mode || 'classic').slice(1);
  }
  function roomSelectColumns() {
    return 'id,created_by,mode,capacity,status,updated_at' + (onlineStakesEnabled ? ',entry_fee' : '') + (onlineChampionshipsEnabled ? ',championship_match' : '');
  }
  function selectedOnlineEntryFee() {
    if (!onlineStakesEnabled || $('online-mode').value !== 'classic') return 0;
    var fee = Number($('online-entry-fee').value) || 0;
    return [0, 50, 100, 500].indexOf(fee) >= 0 ? fee : 0;
  }
  function updateOnlineStakeControls() {
    var selector = $('online-entry-fee'), note = $('online-stake-note');
    if (!selector || !note) return;
    var chess = $('online-mode').value === 'ludo_chess';
    if (!onlineStakesEnabled || !currentUser) {
      selector.disabled = true;
      note.textContent = 'Online room fees are not enabled yet. Free online rooms remain available.';
    } else if (chess) {
      selector.value = '0'; selector.disabled = true;
      note.textContent = 'Ludo Chess rooms stay free. Virtual entry fees are available for Online Classic only.';
    } else {
      selector.disabled = false;
      note.textContent = 'Optional fee per player. It is debited from cloud coins only when the host starts; the winner gets the full pool, and a cancelled match refunds each fee. No cash value.';
    }
    var championshipFee = $('online-championship-fee');
    var championshipEnter = $('online-championship-enter');
    var championshipStatus = $('online-championship-status');
    var canEnterChampionship = !!(onlineChampionshipsEnabled && currentUser && !recoveryMode);
    if (championshipFee) championshipFee.disabled = !canEnterChampionship || !!(onlineChampionship && ['waiting', 'active'].indexOf(onlineChampionship.status) >= 0);
    if (championshipEnter) championshipEnter.disabled = !canEnterChampionship || onlineChampionshipBusy;
    if (!canEnterChampionship && championshipStatus) {
      championshipStatus.textContent = currentUser
        ? 'Championship support is not enabled on this server yet. Free online rooms remain available.'
        : 'Sign in and install the reviewed Championship server migration to enter a bracket.';
    }
  }
  function championshipRoundName(stage) {
    return stage === 1 ? 'Quarter-final' : stage === 2 ? 'Semi-final' : stage === 3 ? 'Final' : 'Championship';
  }
  function renderOnlineChampionship(result) {
    onlineChampionship = result && result.status !== 'none' ? result : null;
    var status = $('online-championship-status');
    var leave = $('online-championship-leave');
    var open = $('online-championship-open');
    var enter = $('online-championship-enter');
    leave.classList.add('hidden'); open.classList.add('hidden');
    if (!result || result.status === 'none') {
      status.textContent = 'Eight signed-in players · Quarter-final → Semi-final → Final. Entry fees are held server-side; leave while waiting for an automatic refund.';
      enter.textContent = 'Enter Championship';
    } else if (result.status === 'waiting') {
      status.textContent = 'Waiting for entrants · ' + Number(result.participants || 0) + '/8 players. ' + Number(result.entry_fee || 0).toLocaleString('en-US') + ' cloud coins are held; you can leave now for a refund.';
      enter.textContent = 'Refresh bracket';
      leave.classList.remove('hidden');
    } else if (result.status === 'active' && result.entry_status === 'eliminated') {
      status.textContent = 'Eliminated after the ' + championshipRoundName(Number(result.stage)) + '. Your bracket is finished; the remaining players continue.';
      enter.textContent = 'View bracket status';
    } else if (result.status === 'active' && result.room_id) {
      status.textContent = championshipRoundName(Number(result.stage)) + ' · match ' + Number(result.match_no || 1) + ' of ' + (result.stage === 1 ? '4' : result.stage === 2 ? '2' : '1') + '. Entry: ' + Number(result.entry_fee || 0).toLocaleString('en-US') + ' cloud coins · full pool: ' + (Number(result.entry_fee || 0) * 8).toLocaleString('en-US') + '.';
      enter.textContent = 'Refresh bracket';
      open.classList.remove('hidden');
    } else if (result.status === 'active') {
      status.textContent = 'You advanced. Waiting for the other matches to finish before the next ' + championshipRoundName(Number(result.stage)) + ' is assigned.';
      enter.textContent = 'Refresh bracket';
    } else if (result.status === 'completed' && result.champion === true) {
      status.textContent = 'Champion! ' + Number(result.prize || 0).toLocaleString('en-US') + ' cloud coins were paid to your wallet, and the exclusive Crown badge is unlocked.';
      enter.textContent = 'Enter another Championship';
    } else if (result.status === 'completed') {
      status.textContent = 'Championship complete. The final winner received the ' + (Number(result.entry_fee || 0) * 8).toLocaleString('en-US') + '-coin pool.';
      enter.textContent = 'Enter another Championship';
    } else {
      status.textContent = 'This Championship is no longer accepting entries.';
      enter.textContent = 'Enter Championship';
    }
    updateOnlineStakeControls();
  }
  function refreshOnlineChampionship() {
    if (!client || !currentUser || !onlineChampionshipsEnabled) return Promise.resolve(null);
    var requestedUserId = currentUser.id;
    var requestedSequence = ++onlineChampionshipSequence;
    return callRpc('get_my_online_championship', {}).then(function (result) {
      if (!currentUser || currentUser.id !== requestedUserId || requestedSequence !== onlineChampionshipSequence) return null;
      renderOnlineChampionship(result);
      return result;
    }).catch(function (error) {
      if (currentUser && currentUser.id === requestedUserId && requestedSequence === onlineChampionshipSequence) {
        $('online-championship-status').textContent = 'Championship status could not be refreshed: ' + errorText(error);
      }
      return null;
    });
  }
  function refreshOnlineStakeCapability() {
    if (!client || !currentUser) {
      onlineStakesEnabled = false;
      onlineChampionshipsEnabled = false;
      onlineChampionship = null;
      updateOnlineStakeControls();
      return Promise.resolve(false);
    }
    var requestedUserId = currentUser.id;
    return callRpc('online_stakes_enabled', {}).then(function (result) {
      if (!currentUser || currentUser.id !== requestedUserId) return false;
      onlineStakesEnabled = result.enabled === true;
      onlineChampionshipsEnabled = onlineStakesEnabled && result.championships === true;
      updateOnlineStakeControls();
      if (onlineStakesEnabled && currentRoomId) refreshRoom();
      if (onlineChampionshipsEnabled) refreshOnlineChampionship();
      else { onlineChampionship = null; renderOnlineChampionship(null); }
      return onlineStakesEnabled;
    }).catch(function () {
      if (currentUser && currentUser.id === requestedUserId) {
        onlineStakesEnabled = false;
        onlineChampionshipsEnabled = false;
        onlineChampionship = null;
        updateOnlineStakeControls();
        renderOnlineChampionship(null);
      }
      return false;
    });
  }
  function setRoomConnectionState(state, message) {
    roomConnectionState = state;
    var line = $('online-room-connection');
    if (!line) return;
    line.dataset.state = state;
    var connectionText = message || ({
      connecting: 'Restoring the latest server match state…',
      connected: 'Connected · server match state is up to date.',
      reconnecting: 'Reconnecting · actions are paused until the latest server state is restored.',
      ended: 'Room ended · final authoritative match state is available.'
    }[state] || '');
    if (line.textContent !== connectionText) line.textContent = connectionText;
    if (currentRoom) renderMatch();
  }
  function removeRealtimeChannel(channel) {
    if (client && channel) client.removeChannel(channel);
  }
  function clearMultiGraceExpiry() {
    if (multiGraceExpiryTimer) window.clearTimeout(multiGraceExpiryTimer);
    multiGraceExpiryTimer = null;
    multiGraceExpiryKey = '';
    multiGraceRetryKey = '';
    multiGraceRetryAt = 0;
  }
  function earliestDisconnectedRoomMember(room) {
    var earliest = null;
    (room && Array.isArray(room.roster) ? room.roster : []).forEach(function (member) {
      if (!member || !member.disconnected_at) return;
      var disconnectedAt = Date.parse(member.disconnected_at);
      var seat = Number(member.seat);
      if (!Number.isInteger(seat) || !Number.isFinite(disconnectedAt)) return;
      var candidate = { seat: seat, disconnectedAt: disconnectedAt, until: disconnectedAt + 20000 };
      if (!earliest || candidate.until < earliest.until) earliest = candidate;
    });
    return earliest;
  }
  function scheduleMultiSeatGraceExpiry(room) {
    var state = room && room.matchState && room.matchState.state;
    if (!room || room.id !== currentRoomId || room.mode !== 'classic' || room.status !== 'active' ||
        !currentUser || !state || state.phase === 'over' || roomConnectionState === 'ended') {
      clearMultiGraceExpiry();
      return;
    }
    var disconnected = earliestDisconnectedRoomMember(room);
    if (!disconnected) {
      clearMultiGraceExpiry();
      return;
    }
    var key = room.id + ':' + disconnected.seat + ':' + disconnected.disconnectedAt;
    if (key === multiGraceExpiryKey && (multiGraceExpiryTimer || multiGraceExpiryInFlightKey === key)) return;
    if (multiGraceExpiryTimer) window.clearTimeout(multiGraceExpiryTimer);
    multiGraceExpiryTimer = null;
    if (key !== multiGraceRetryKey) {
      multiGraceRetryKey = '';
      multiGraceRetryAt = 0;
    }
    multiGraceExpiryKey = key;

    function later(delay) {
      if (currentRoomId === room.id && multiGraceExpiryKey === key) {
        multiGraceExpiryTimer = window.setTimeout(expire, delay);
      }
    }
    function expire() {
      multiGraceExpiryTimer = null;
      if (currentRoomId !== room.id || multiGraceExpiryKey !== key) return;
      if (multiGraceExpiryInFlightKey) { later(1000); return; }
      if (!currentUser || roomConnectionState !== 'connected') { later(3000); return; }
      var currentCandidate = earliestDisconnectedRoomMember(currentRoom);
      if (!currentCandidate || currentCandidate.seat !== disconnected.seat || currentCandidate.disconnectedAt !== disconnected.disconnectedAt) {
        scheduleMultiSeatGraceExpiry(currentRoom);
        return;
      }
      var remaining = disconnected.until - Date.now();
      if (remaining > 0) { later(remaining + 250); return; }
      multiGraceExpiryInFlightKey = key;
      callRpc('expire_grace', { p_room_id: room.id }).then(function () {
        if (currentRoomId !== room.id || multiGraceExpiryKey !== key) return null;
        // Realtime may already have refreshed the roster. A short retry also
        // covers a server/client clock skew that made the authoritative call early.
        multiGraceRetryKey = key;
        multiGraceRetryAt = Date.now() + 3000;
        multiGraceExpiryKey = '';
        return refreshRoom().then(function (refreshed) {
          if (!refreshed && currentRoomId === room.id && currentRoom && !multiGraceExpiryKey) {
            multiGraceExpiryKey = key;
            later(3000);
          }
        });
      }).catch(function (error) {
        if (currentRoomId !== room.id || multiGraceExpiryKey !== key) return;
        if (/schema cache|Could not find the function|PGRST202/i.test(errorText(error))) {
          clearMultiGraceExpiry();
          return;
        }
        later(3000);
      }).finally(function () {
        if (multiGraceExpiryInFlightKey === key) multiGraceExpiryInFlightKey = '';
      });
    }

    var delay = Math.max(0, disconnected.until - Date.now() + 1200);
    if (multiGraceRetryKey === key) delay = Math.max(delay, multiGraceRetryAt - Date.now());
    later(delay);
  }
  function roomRecoveryToken(roomId, userId) {
    return String(roomId || '') + ':' + String(userId || '');
  }
  function resetRoomRecovery() {
    roomDisconnectKey = '';
    roomDisconnectPromise = null;
    roomRecoveryAttemptKey = '';
    roomRecoveryAttempt = null;
  }
  function noteRoomDisconnect(roomId, userId) {
    if (!roomId || !userId || currentRoomId !== roomId || !currentUser || currentUser.id !== userId ||
        !currentRoom || currentRoom.mode !== 'classic' || currentRoom.status !== 'active') return Promise.resolve(null);
    var key = roomRecoveryToken(roomId, userId);
    if (roomDisconnectKey === key) return roomDisconnectPromise || Promise.resolve(null);
    roomDisconnectKey = key;
    roomDisconnectPromise = callRpc('note_disconnect', { p_room_id: roomId }).catch(function () { return null; });
    return roomDisconnectPromise;
  }
  function recoverRoomConnection(roomId, userId) {
    if (!client || !roomId || !userId) return Promise.resolve(null);
    var key = roomRecoveryToken(roomId, userId);
    if (roomRecoveryAttempt && roomRecoveryAttemptKey === key) return roomRecoveryAttempt;
    var waitForDisconnect = roomDisconnectKey === key ? roomDisconnectPromise : null;
    var attempt = Promise.resolve(waitForDisconnect).then(function () {
      if (currentRoomId !== roomId || !currentUser || currentUser.id !== userId ||
          !currentRoom || currentRoom.mode !== 'classic' || currentRoom.status !== 'active') return null;
      return callRpc('rejoin_match', { p_room_id: roomId });
    }).then(function (result) {
      if (roomDisconnectKey === key) {
        roomDisconnectKey = '';
        roomDisconnectPromise = null;
      }
      return result;
    }).catch(function (error) {
      if (currentRoomId === roomId && currentUser && currentUser.id === userId &&
          !/rejoin_match|schema cache|Could not find the function|PGRST202/i.test(errorText(error))) {
        announce('Rejoin failed: ' + errorText(error), true);
      }
      return null;
    });
    roomRecoveryAttemptKey = key;
    roomRecoveryAttempt = attempt;
    attempt.then(function () {
      if (roomRecoveryAttempt === attempt) {
        roomRecoveryAttempt = null;
        roomRecoveryAttemptKey = '';
      }
    });
    return attempt;
  }
  function clearRoomChannel() {
    var channel = roomChannel;
    roomChannel = null;
    roomChannelStatus = 'idle';
    removeRealtimeChannel(channel);
    var botChannel = botSeatChannel;
    botSeatChannel = null;
    removeRealtimeChannel(botChannel);
    var chatChannel = roomChatChannel;
    roomChatChannel = null;
    removeRealtimeChannel(chatChannel);
  }
  function resetRoomChatState() {
    roomChatPending = [];
    roomChatSeen = Object.create(null);
  }
  function clearAccountChannels() {
    clearRoomChannel();
    accountRefreshSequence++;
    removeRealtimeChannel(walletChannel);
    removeRealtimeChannel(profileChannel);
    removeRealtimeChannel(historyChannel);
    walletChannel = null;
    profileChannel = null;
    historyChannel = null;
    historyRequestSequence++;
    historyRows = [];
    historyHasMore = false;
    historyLoadingMore = false;
    historyRefreshPending = false;
    historyOpponentLabels = Object.create(null);
    var historyList = $('online-history-list');
    if (historyList) historyList.replaceChildren();
    var historyEmpty = $('online-history-empty');
    if (historyEmpty) historyEmpty.classList.remove('hidden');
    var historyButton = $('online-history-load-more');
    if (historyButton) {
      historyButton.classList.add('hidden');
      historyButton.disabled = false;
      historyButton.setAttribute('aria-busy', 'false');
      historyButton.textContent = 'Load more tables';
    }
    var historyStatus = $('online-history-more-status');
    if (historyStatus) { historyStatus.textContent = ''; historyStatus.classList.add('hidden'); }
    clearHistoryFeedback();
  }
  function setHistoryFeedback(message, retryDisabled) {
    var feedback = $('online-history-feedback');
    var feedbackMessage = $('online-history-feedback-message');
    var retryButton = $('online-history-retry');
    if (!feedback || !feedbackMessage || !retryButton) return;
    feedbackMessage.textContent = message;
    retryButton.disabled = !!retryDisabled;
    feedback.classList.remove('hidden');
  }
  function clearHistoryFeedback() {
    var feedback = $('online-history-feedback');
    var feedbackMessage = $('online-history-feedback-message');
    var retryButton = $('online-history-retry');
    if (feedbackMessage) feedbackMessage.textContent = '';
    if (retryButton) retryButton.disabled = false;
    if (feedback) feedback.classList.add('hidden');
  }
  function historyFeedbackVisible() {
    var feedback = $('online-history-feedback');
    return !!(feedback && !feedback.classList.contains('hidden'));
  }
  function clearRoomSelection(clearStoredState) {
    roomRestoreSequence++;
    roomRestorePromise = null;
    roomRestoreUserId = '';
    roomRestoreRoomId = '';
    roomRefreshSequence++;
    clearMultiGraceExpiry();
    resetRoomRecovery();
    clearRoomChannel();
    resetRoomChatState();
    currentRoomId = '';
    currentRoom = null;
    pendingMatchAction = null;
    selectedChessSquare = -1;
    selectedChessMoves = [];
    pendingChessPromotion = null;
    pendingChessDrawClaim = null;
    chessPlayViewDismissed = false;
    classicPlayViewDismissed = false;
    chessMoveHistoryCache = { roomId: '', version: null, rows: [], captures: [] };
    chessReviewCache = { roomId: '', version: null, timeline: null };
    chessReviewIndex = null;
    chessAnnouncementRoomId = ''; chessAnnouncementVersion = null;
    chessAnnouncementState = null; chessAnnouncementDrawOffer = null;
    if (clearStoredState) {
      sessionStorage.removeItem('crossfour.online.pending-match-action');
      sessionStorage.removeItem('crossfour.online.room');
    }
    setRoomConnectionState('idle', '');
    if (window.__cf && window.__cf.clearOnline) window.__cf.clearOnline();
    renderRoom();
  }
  function showRoomChatRow(row) {
    if (!row || row.room_id !== currentRoomId || !currentRoom || currentRoom.id !== currentRoomId || !currentUser) return false;
    if (onlineChatChoices.indexOf(row.message) < 0) return false;
    var messageId = row.id == null ? '' : String(row.id);
    if (messageId && roomChatSeen[messageId]) return false;
    var member = (currentRoom.roster || []).find(function (candidate) { return candidate.user_id === row.user_id; });
    if (!member || !window.__cf || typeof window.__cf.showOnlineChatMessage !== 'function') return false;
    if (!window.__cf.showOnlineChatMessage(Number(member.seat), row.message)) return false;
    if (messageId) roomChatSeen[messageId] = true;
    return true;
  }
  function receiveRoomChat(change) {
    var row = change && change.new;
    if (!row || row.room_id !== currentRoomId) return;
    if (!currentRoom || currentRoom.id !== row.room_id || !window.__cf || !window.__cf.game || !window.__cf.game.online) {
      if (roomChatPending.length >= 32) roomChatPending.shift();
      roomChatPending.push(row);
      return;
    }
    showRoomChatRow(row);
  }
  function flushRoomChatPending() {
    var pending = roomChatPending;
    roomChatPending = [];
    pending.forEach(showRoomChatRow);
  }
  function sendOnlineRoomChat(message) {
    if (onlineChatChoices.indexOf(message) < 0) {
      announce('Choose one of the available Quick Chat messages.', true);
      return Promise.resolve(false);
    }
    if (!onlineQuickChatEnabled()) {
      announce('Online Quick Chat is not enabled in this build yet.', true);
      return Promise.resolve(false);
    }
    if (!client || !currentUser || isAnonymousUser() || !currentRoom || currentRoom.mode !== 'classic' || currentRoom.status !== 'active' || roomConnectionState !== 'connected') {
      announce('Quick Chat is available in a connected Online Classic match.', true);
      return Promise.resolve(false);
    }
    if (roomChatSending) return Promise.resolve(false);
    var roomId = currentRoomId;
    var userId = currentUser.id;
    roomChatSending = true;
    return client.rpc('send_room_chat', { p_room_id: roomId, p_message: message }).then(function (result) {
      if (result.error) throw result.error;
      var row = rpcObject(result.data);
      if (currentRoomId !== roomId || !currentUser || currentUser.id !== userId) return false;
      if (row.room_id !== roomId || row.user_id !== userId || row.message !== message) throw new Error('The Quick Chat response was invalid.');
      showRoomChatRow(row);
      return true;
    }).catch(function (error) {
      if (currentRoomId === roomId && currentUser && currentUser.id === userId) {
        if (quickChatUnavailable(error)) announce('Online Quick Chat is not available yet. The match continues without it.', true);
        else if (/wait|cooldown/i.test(errorText(error))) announce('Please wait a moment before sending another Quick Chat message.', true);
        else announce('Quick Chat could not be delivered. Check your room connection and try again.', true);
      }
      return false;
    }).finally(function () { roomChatSending = false; });
  }
  if (window.__cf && typeof window.__cf.setOnlineChatSender === 'function') window.__cf.setOnlineChatSender(sendOnlineRoomChat);
  function invokeRpc(name, args) {
    if (!client) return Promise.reject(new Error('Online services are not configured yet.'));
    return client.rpc(name, args).then(function (result) {
      if (result.error) throw result.error;
      return rpcObject(result.data);
    });
  }
  function cleanupStaleWaitingRooms() {
    if (!client || !currentUser) return Promise.resolve(0);
    if (staleRoomCleanupPromise) return staleRoomCleanupPromise;
    var request = Promise.resolve().then(function () {
      return invokeRpc('expire_stale_waiting_rooms', {});
    }).catch(function () { return 0; });
    staleRoomCleanupPromise = request.finally(function () { staleRoomCleanupPromise = null; });
    return staleRoomCleanupPromise;
  }
  function callRpc(name, args) {
    if (!client) return Promise.reject(new Error('Online services are not configured yet.'));
    if (name === 'quick_match' || name === 'quick_match_wager') {
      return cleanupStaleWaitingRooms().then(function () { return invokeRpc(name, args); });
    }
    return invokeRpc(name, args);
  }
  function openOnline() {
    home.classList.add('hidden');
    screen.classList.remove('hidden');
    updateRoomModeOptions();
    $('online-back').focus({ preventScroll: true });
    if (!isConfigured()) {
      announce('Online setup is pending: this build has no configured Supabase project.', true);
      return;
    }
    if (!client) {
      announce('Connecting to the online sign-in service…');
      ensureClient().then(function () {
        if (currentUser && !isAnonymousUser()) refreshAccount();
        else if (currentUser) restoreActiveRoom();
        if (pendingInvite && currentUser && !isAnonymousUser()) attemptPendingInvite();
      }).catch(function (error) { announce('Online sign-in could not load: ' + errorText(error), true); });
    } else if (currentUser) {
      if (!isAnonymousUser()) refreshAccount();
      if (!pendingInvite || isAnonymousUser()) restoreActiveRoom();
    }
    if (pendingInvite && currentUser && !isAnonymousUser()) attemptPendingInvite();
  }
  function closeOnline() {
    screen.classList.add('hidden');
    home.classList.remove('hidden');
    $('btn-online').focus({ preventScroll: true });
  }
  function chessModeSelected() { return !!$('online-mode') && $('online-mode').value === 'ludo_chess'; }
  function updateChessAuthControls() {
    var chessMode = chessModeSelected();
    $('online-signup').classList.toggle('hidden', chessMode);
    $('online-email-signup-note').classList.toggle('hidden', chessMode);
    $('online-guest-chess-option').classList.toggle('hidden', !chessMode);
    $('online-guest-online-option').classList.toggle('hidden', !chessMode || !anonymousChessEnabled() || !!currentUser);
    $('online-auth-title').textContent = chessMode ? 'Online Chess' : 'Sign in with email';
    renderGuestChessControls();
  }
  function renderAuthActions() {
    ['online-signin', 'online-signup', 'online-reset-request'].forEach(function (id) {
      $(id).disabled = authRequestInFlight || !client || !emailPasswordEnabled();
    });
    $('online-email').disabled = authRequestInFlight;
    $('online-password').disabled = authRequestInFlight;
  }
  function setAuthRequestBusy(busy) {
    authRequestInFlight = !!busy;
    if (authRequestInFlight) authPanel.setAttribute('aria-busy', 'true');
    else authPanel.removeAttribute('aria-busy');
    renderAuthActions();
  }
  function renderAccount() {
    var signedIn = !!currentUser;
    var anonymous = isAnonymousUser();
    var accountUser = signedIn && !anonymous;
    var recovering = !!recoveryMode;
    updateChessAuthControls();
    authPanel.classList.toggle('hidden', signedIn || recovering);
    recoveryPanel.classList.toggle('hidden', !recovering);
    accountPanel.classList.toggle('hidden', !accountUser || recovering);
    roomPanel.classList.toggle('hidden', !signedIn || recovering);
    $('online-history-panel').classList.toggle('hidden', anonymous);
    renderGuestChessControls();
    renderRoomEntryControls();
    if (!accountUser) {
      onlineStakesEnabled = false;
      onlineChampionshipsEnabled = false;
      onlineChampionship = null;
    }
    updateOnlineStakeControls();
    $('online-signout').disabled = !accountUser;
    renderAuthActions();
    $('online-recovery-submit').disabled = !client || !recovering;
    if (!isConfigured()) {
      $('online-config-note').textContent = chessModeSelected()
        ? 'Online rooms are not configured in this build. You can still play Chess locally as a guest against the computer.'
        : 'Waiting for the Online Ludo Supabase URL and publishable key. Offline play remains available.';
    } else if (chessModeSelected()) {
      $('online-config-note').textContent = anonymousChessEnabled()
        ? 'Play locally as a guest, use the separately gated server guest Chess flow, or sign in with an existing account for online human rooms.'
        : 'Play a local guest game against the computer, or sign in with an existing account for online human rooms.';
    } else if (!emailPasswordEnabled()) {
      $('online-config-note').textContent = 'Email/password sign-in is disabled for this project. Offline play remains available.';
    } else {
      $('online-config-note').textContent = 'Sign in with email/password or create an account for immediate access. Password-reset email is available if you need it.';
    }
    if (recovering) {
      $('online-wallet-coins').textContent = '—';
      $('online-wallet-diamonds').textContent = '—';
      announce('Choose a new password to finish account recovery.');
      return;
    }
    if (!signedIn) {
      profileNameDraftUserId = '';
      profileNameDraftValue = '';
      if (window.OnlineProfileNameFeedback) window.OnlineProfileNameFeedback.setValue('');
      else $('online-profile-name').value = '';
      $('online-wallet-coins').textContent = '—';
      $('online-wallet-diamonds').textContent = '—';
      if (chessModeSelected()) announce('Play Chess as a guest against the computer, or sign in for online human rooms.');
      else if (client && emailPasswordEnabled()) announce('Sign in to create or join online rooms.');
      else if (client) announce('Online Ludo email/password authentication is not enabled.', true);
      return;
    }
    if (anonymous) {
      profileNameDraftUserId = '';
      profileNameDraftValue = '';
      if (window.OnlineProfileNameFeedback) window.OnlineProfileNameFeedback.setValue('');
      else $('online-profile-name').value = '';
      $('online-wallet-coins').textContent = '—';
      $('online-wallet-diamonds').textContent = '—';
      if (screen && !screen.classList.contains('hidden')) announce('Guest session · Chess room membership only. No profile, wallet, currency, or referral privileges.');
      return;
    }
    $('online-profile-handle').textContent = 'Loading profile…';
  }
  function readCredentials() {
    var emailField = $('online-email');
    var passwordField = $('online-password');
    if (!emailField.checkValidity()) { emailField.reportValidity(); return null; }
    if (!passwordField.value) {
      passwordField.focus();
      announce('Enter your password to continue.', true);
      return null;
    }
    var credentials = { email: emailField.value.trim(), password: passwordField.value };
    passwordField.value = '';
    return credentials;
  }
  function signInWithPassword() {
    if (!client || !emailPasswordEnabled()) return announce('Email/password sign-in is unavailable.', true);
    if (authRequestInFlight) return;
    var credentials = readCredentials();
    if (!credentials) return;
    setAuthRequestBusy(true);
    announce('Signing in…');
    var request;
    try { request = client.auth.signInWithPassword(credentials); }
    catch (error) { request = Promise.reject(error); }
    return Promise.resolve(request).then(function (result) {
      if (result.error) throw result.error;
      var session = result.data && result.data.session;
      if (!session || !session.user) return announce('Sign-in could not start a session. Please try again.', true);
      recoveryMode = false;
      currentUser = session.user;
      renderAccount();
      announce('Signed in. Your online account is ready.');
      return refreshAccount();
    }).catch(function (error) { announce('Sign-in failed: ' + errorText(error), true); })
      .finally(function () { setAuthRequestBusy(false); });
  }
  function signUpWithPassword() {
    if (!client || !emailPasswordEnabled()) return announce('Email/password account creation is unavailable.', true);
    if (authRequestInFlight) return;
    var credentials = readCredentials();
    if (!credentials) return;
    setAuthRequestBusy(true);
    announce('Creating your account…');
    var request;
    try { request = client.auth.signUp({ email: credentials.email, password: credentials.password }); }
    catch (error) { request = Promise.reject(error); }
    return Promise.resolve(request).then(function (result) {
      if (result.error) throw result.error;
      var session = result.data && result.data.session;
      if (session && session.user) {
        currentUser = session.user;
        renderAccount();
        announce('Account created and signed in.');
        return refreshAccount();
      }
      announce('Account created, but automatic sign-in did not start. Sign in with the same email and password.', true);
    }).catch(function (error) { announce('Account creation failed: ' + errorText(error), true); })
      .finally(function () { setAuthRequestBusy(false); });
  }
  function requestPasswordReset() {
    if (!client || !emailPasswordEnabled()) return announce('Password reset is unavailable.', true);
    if (authRequestInFlight) return;
    var emailField = $('online-email');
    if (!emailField.checkValidity()) { emailField.reportValidity(); return; }
    setAuthRequestBusy(true);
    announce('Requesting a password reset…');
    var request;
    try { request = client.auth.resetPasswordForEmail(emailField.value.trim(), { redirectTo: authRedirectUrl() }); }
    catch (error) { request = Promise.reject(error); }
    return Promise.resolve(request).then(function (result) {
      if (result.error) throw result.error;
      announce('If an account exists for that address, a reset link will be sent. Supabase default email only reaches project-team addresses; if this address is not on the team, the link will not arrive until custom SMTP is configured.');
    }).catch(function (error) { announce('Password reset could not be requested: ' + errorText(error), true); })
      .finally(function () { setAuthRequestBusy(false); });
  }
  function updateRecoveredPassword(event) {
    event.preventDefault();
    if (!client || !recoveryMode) return;
    var passwordField = $('online-new-password');
    if (!passwordField.value) { passwordField.focus(); return announce('Enter a new password.', true); }
    var password = passwordField.value;
    passwordField.value = '';
    $('online-recovery-submit').disabled = true;
    announce('Updating your password…');
    client.auth.updateUser({ password: password }).then(function (result) {
      if (result.error) throw result.error;
      recoveryMode = false;
      renderAccount();
      announce('Password updated. You are signed in.');
      return refreshAccount();
    }).catch(function (error) { announce('Password could not be updated: ' + errorText(error), true); })
      .finally(function () { $('online-recovery-submit').disabled = !client || !recoveryMode; });
  }
  function refreshAccount() {
    if (!client || !currentUser || isAnonymousUser()) {
      accountRefreshSequence++;
      $('online-wallet-coins').textContent = '—';
      $('online-wallet-diamonds').textContent = '—';
      return Promise.resolve();
    }
    var requestedUserId = currentUser.id;
    var requestedSequence = ++accountRefreshSequence;
    refreshOnlineStakeCapability();
    return Promise.all([
      client.from('profiles').select('handle,display_name').eq('id', currentUser.id).maybeSingle(),
      client.from('wallets').select('coins,diamonds').eq('user_id', currentUser.id).maybeSingle()
    ]).then(function (results) {
      if (requestedSequence !== accountRefreshSequence || !currentUser || currentUser.id !== requestedUserId) return;
      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      var profile = results[0].data;
      var wallet = results[1].data;
      if (profile) {
        var profileNameField = $('online-profile-name');
        var savedDisplayName = profile.display_name || '';
        var hasCurrentDraft = profileNameDraftUserId === requestedUserId && profileNameDraftValue === profileNameField.value;
        if (!hasCurrentDraft || profileNameDraftValue === savedDisplayName) {
          profileNameDraftUserId = '';
          profileNameDraftValue = '';
          if (window.OnlineProfileNameFeedback) window.OnlineProfileNameFeedback.setValue(savedDisplayName);
          else profileNameField.value = savedDisplayName;
        }
        $('online-profile-handle').textContent = '@' + (profile.handle || 'player');
      } else {
        $('online-profile-handle').textContent = 'Profile is being created…';
      }
      $('online-wallet-coins').textContent = wallet ? Number(wallet.coins).toLocaleString() : '0';
      $('online-wallet-diamonds').textContent = wallet ? Number(wallet.diamonds).toLocaleString() : '0';
      return refreshHistory();
    }).catch(function (error) {
      if (requestedSequence !== accountRefreshSequence || !currentUser || currentUser.id !== requestedUserId) return;
      announce('Account data could not be loaded: ' + errorText(error), true);
    });
  }
  function historyStatusLabel(status) {
    var label = String(status || 'unknown').replace(/[_-]+/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  function historyOutcome(match, userId) {
    var status = String(match.status || '').toLowerCase();
    if (status === 'active') return { label: 'In progress', tone: 'live' };
    if (status === 'completed') {
      if (match.winner_id) return match.winner_id === userId
        ? { label: 'You won', tone: 'win' }
        : { label: 'Another player won', tone: 'loss' };
      return { label: 'No winner recorded', tone: 'neutral' };
    }
    return { label: historyStatusLabel(status || 'unknown'), tone: 'neutral' };
  }
  function historyDate(value) {
    if (!value) return '';
    var date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
  }
  function historyProfileLabel(profile, seat) {
    var displayName = String(profile && profile.display_name || '').trim();
    var handle = String(profile && profile.handle || '').trim();
    if (displayName && handle) return displayName + ' (@' + handle + ')';
    if (displayName) return displayName;
    if (handle) return '@' + handle;
    return 'Player (seat ' + (Number(seat) + 1) + ')';
  }
  function historyOpponentLabel(match, userId, members, profiles) {
    var matchMembers = (members || []).filter(function (member) {
      return member.room_id === match.room_id && member.user_id !== userId;
    }).sort(function (a, b) { return Number(a.seat) - Number(b.seat); });
    if (!matchMembers.length) return 'Opponent details unavailable';
    var profileById = Object.create(null);
    (profiles || []).forEach(function (profile) { profileById[profile.id] = profile; });
    var names = matchMembers.map(function (member) {
      return historyProfileLabel(profileById[member.user_id], member.seat);
    });
    return names.length === 1 ? 'vs ' + names[0] : 'With ' + names.join(' · ');
  }
  function loadHistoryOpponents(matches, userId) {
    var roomIds = [];
    (matches || []).forEach(function (match) {
      if (match.room_id && roomIds.indexOf(match.room_id) === -1) roomIds.push(match.room_id);
    });
    if (!roomIds.length) return Promise.resolve({ members: [], profiles: [] });
    return client.from('room_members').select('room_id,user_id,seat').in('room_id', roomIds)
      .then(function (result) {
        if (result.error) throw result.error;
        var members = result.data || [];
        var profileIds = [];
        members.forEach(function (member) {
          if (member.user_id && member.user_id !== userId && profileIds.indexOf(member.user_id) === -1) profileIds.push(member.user_id);
        });
        if (!profileIds.length) return { members: members, profiles: [] };
        return client.from('profiles').select('id,display_name,handle').in('id', profileIds)
          .then(function (profileResult) {
            return { members: members, profiles: profileResult.error ? [] : (profileResult.data || []) };
          })
          .catch(function () { return { members: members, profiles: [] }; });
      })
      .catch(function () { return { members: [], profiles: [] }; });
  }
  function rememberHistoryOpponents(matches, userId) {
    return loadHistoryOpponents(matches, userId).then(function (players) {
      if (!currentUser || currentUser.id !== userId) return;
      (matches || []).forEach(function (match) {
        if (match.room_id) historyOpponentLabels[match.room_id] = historyOpponentLabel(match, userId, players.members, players.profiles);
      });
      renderHistoryRows();
    });
  }
  function renderHistoryRows() {
    var list = $('online-history-list');
    list.replaceChildren();
    historyRows.forEach(function (match) {
      var item = document.createElement('li');
      item.dataset.historyMode = match.mode === 'ludo_chess' ? 'ludo_chess' : 'classic';
      var title = document.createElement('b');
      title.textContent = modeLabel(match.mode) + ' · ' + historyStatusLabel(match.status);
      var outcome = historyOutcome(match, currentUser && currentUser.id);
      var outcomeLabel = document.createElement('span');
      outcomeLabel.className = 'online-history-outcome';
      outcomeLabel.dataset.outcome = outcome.tone;
      outcomeLabel.textContent = outcome.label;
      var opponents = document.createElement('small');
      opponents.className = 'online-history-players';
      opponents.textContent = (match.room_id && historyOpponentLabels[match.room_id]) || 'Opponent details unavailable';
      var detail = document.createElement('small');
      var dates = [];
      var startedAt = historyDate(match.started_at);
      var finishedAt = historyDate(match.finished_at);
      if (startedAt) dates.push('Started ' + startedAt);
      if (finishedAt) dates.push('Finished ' + finishedAt);
      detail.textContent = dates.join(' · ') || 'Date unavailable';
      item.append(title, outcomeLabel, opponents, detail);
      list.appendChild(item);
    });
    $('online-history-empty').classList.toggle('hidden', historyRows.length > 0);
    var button = $('online-history-load-more');
    if (button) {
      button.classList.toggle('hidden', !historyHasMore);
      button.disabled = historyLoadingMore;
      button.setAttribute('aria-busy', historyLoadingMore ? 'true' : 'false');
      button.textContent = historyLoadingMore ? 'Loading…' : 'Load more tables';
    }
    var status = $('online-history-more-status');
    if (status) {
      status.textContent = !historyRows.length ? '' : historyLoadingMore
        ? 'Loading older tables…'
        : historyHasMore ? 'Showing ' + historyRows.length + ' recent tables.' : 'All ' + historyRows.length + ' tables loaded.';
      status.classList.toggle('hidden', historyRows.length === 0);
    }
  }
  function refreshHistory(isManualRetry) {
    if (!client || !currentUser || isAnonymousUser()) return Promise.resolve();
    if (historyLoadingMore) {
      historyRefreshPending = true;
      if (isManualRetry === true) setHistoryFeedback('Refreshing match history…', true);
      return Promise.resolve();
    }
    var requestedUserId = currentUser.id;
    var requestedSequence = ++historyRequestSequence;
    var requestedCount = Math.max(HISTORY_PAGE_SIZE, historyRows.length);
    if (isManualRetry === true || historyFeedbackVisible()) {
      setHistoryFeedback('Refreshing match history…', true);
    }
    return client.from('match_history')
      .select('id,room_id,mode,status,winner_id,started_at,finished_at')
      .order('started_at', { ascending: false })
      .range(0, requestedCount)
      .then(function (result) {
        if (result.error) throw result.error;
        if (requestedSequence !== historyRequestSequence || !currentUser || currentUser.id !== requestedUserId) return;
        var data = Array.isArray(result.data) ? result.data : [];
        historyRows = data.slice(0, requestedCount);
        historyHasMore = data.length > requestedCount;
        renderHistoryRows();
        clearHistoryFeedback();
        if (isManualRetry === true) announce('Match history refreshed.');
        return rememberHistoryOpponents(historyRows, requestedUserId);
      }).catch(function () {
        if (requestedSequence !== historyRequestSequence || !currentUser || currentUser.id !== requestedUserId) return;
        setHistoryFeedback('Match history could not be refreshed.', false);
        announce('Match history could not be refreshed. Try again when your connection is stable.', true);
      });
  }
  function loadMoreHistory() {
    if (!client || !currentUser || isAnonymousUser() || !historyHasMore || historyLoadingMore) return Promise.resolve();
    var requestedUserId = currentUser.id;
    var requestedSequence = ++historyRequestSequence;
    var offset = historyRows.length;
    historyLoadingMore = true;
    renderHistoryRows();
    return client.from('match_history')
      .select('id,room_id,mode,status,winner_id,started_at,finished_at')
      .order('started_at', { ascending: false })
      .range(offset, offset + HISTORY_PAGE_SIZE)
      .then(function (result) {
        if (result.error) throw result.error;
        if (requestedSequence !== historyRequestSequence || !currentUser || currentUser.id !== requestedUserId) return;
        var page = Array.isArray(result.data) ? result.data : [];
        var seen = Object.create(null);
        historyRows = historyRows.concat(page.slice(0, HISTORY_PAGE_SIZE)).filter(function (match) {
          if (!match || match.id == null) return true;
          var id = String(match.id);
          if (seen[id]) return false;
          seen[id] = true;
          return true;
        });
        historyHasMore = page.length > HISTORY_PAGE_SIZE;
        renderHistoryRows();
        clearHistoryFeedback();
        return rememberHistoryOpponents(page.slice(0, HISTORY_PAGE_SIZE), requestedUserId);
      }).catch(function () {
        if (requestedSequence !== historyRequestSequence || !currentUser || currentUser.id !== requestedUserId) return;
        setHistoryFeedback('Older match history could not be loaded.', false);
        announce('Older match history could not be loaded. Try again when your connection is stable.', true);
      }).finally(function () {
        if (requestedSequence !== historyRequestSequence || !currentUser || currentUser.id !== requestedUserId) return;
        historyLoadingMore = false;
        renderHistoryRows();
        if (historyRefreshPending) {
          historyRefreshPending = false;
          refreshHistory(historyFeedbackVisible());
        }
      });
  }
  function renderRoomEntryControls() {
    var hasCurrentRoom = !!currentRoomId;
    var anonymous = isAnonymousUser();
    $('online-room-entry').classList.toggle('hidden', hasCurrentRoom || anonymous);
    $('online-room-entry-note').classList.toggle('hidden', !hasCurrentRoom || anonymous);
    renderGuestChessControls();
  }
  function renderRoomRules(room) {
    var panel = $('online-room-rules');
    var list = $('online-room-rules-list');
    if (!panel || !list) return;
    list.replaceChildren();
    if (!room || room.mode !== 'classic') {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    var rules = room.locked_rules;
    var keys = ['safeSquares', 'captureToEnter', 'blocks', 'bonusOnCapture', 'bonusOnHome', 'arrows', 'noCapture'];
    var valid = rules && typeof rules === 'object' && !Array.isArray(rules) &&
      (rules.rollStyle === 'star' || rules.rollStyle === 'classic') &&
      keys.every(function (key) { return typeof rules[key] === 'boolean'; });
    if (!valid) {
      $('online-room-rules-note').textContent = room.lockedRulesAvailable === false
        ? 'Rule details are unavailable on this server version. The room can still be played using its server rules.'
        : 'A complete rule summary is not available for this table; no settings have been assumed.';
      return;
    }
    $('online-room-rules-note').textContent = room.status === 'waiting'
      ? 'Review the host-locked rules before marking Ready. They stay fixed for this table.'
      : 'These host-chosen rules stay fixed for this table.';
    var rows = [
      ['Roll style', rules.rollStyle === 'star' ? 'Star · 6s stack' : 'Classic · move each 6 first'],
      ['Safe squares', rules.safeSquares ? 'On' : 'Off'],
      ['Capture to enter home', rules.captureToEnter ? 'On' : 'Off'],
      ['Blocks', rules.blocks ? 'On' : 'Off'],
      ['Bonus on capture', rules.bonusOnCapture ? 'On' : 'Off'],
      ['Bonus on reaching home', rules.bonusOnHome ? 'On' : 'Off'],
      ['Arrow tiles', rules.arrows ? 'On' : 'Off'],
      ['Captures', rules.noCapture ? 'Disabled' : 'Allowed']
    ];
    rows.forEach(function (row) {
      var item = document.createElement('div');
      var label = document.createElement('dt');
      var value = document.createElement('dd');
      label.textContent = row[0];
      value.textContent = row[1];
      item.append(label, value);
      list.appendChild(item);
    });
  }
  function renderRoom() {
    var room = currentRoom;
    scheduleMultiSeatGraceExpiry(room);
    var card = $('online-room-card');
    var inviteAvailable = !!(room && room.status === 'waiting' && room.inviteCode);
    ['online-copy-invite', 'online-share-invite'].forEach(function (id) {
      var action = $(id);
      if (!action) return;
      action.disabled = !inviteAvailable;
      if (inviteAvailable) action.removeAttribute('aria-describedby');
      else action.setAttribute('aria-describedby', 'online-invite-closed');
    });
    var inviteNotice = $('online-invite-closed');
    var guestRoom = !!(room && (room.botSeat || isAnonymousUser()));
    ['online-invite-label', 'online-invite-row', 'online-invite-help', 'online-invite-feedback'].forEach(function (id) {
      $(id).classList.toggle('hidden', guestRoom);
    });
    inviteNotice.classList.toggle('hidden', !room || inviteAvailable || guestRoom);
    inviteNotice.textContent = !room || inviteAvailable || guestRoom ? '' : room.status === 'waiting'
      ? 'An invite link is not available for this table.'
      : room.status === 'active'
        ? 'This table has started. New players cannot join, so invite links are disabled.'
        : 'This table is closed. New players cannot join, so invite links are disabled.';
    renderRoomEntryControls();
    renderRoomRules(room);
    card.classList.toggle('hidden', !room);
    renderGuestChessControls();
    if (!room) { $('online-start-room').disabled = true; $('online-chess-resume').classList.add('hidden'); renderMatch(); return; }
    if (room.status === 'completed' || room.status === 'cancelled' || (room.matchState && room.matchState.state && room.matchState.state.phase === 'over')) setRoomConnectionState('ended');
    var roster = Array.isArray(room.roster) ? room.roster : [];
    var readyCount = roster.filter(function (member) { return !!member.ready; }).length;
    var unreadyCount = roster.length - readyCount;
    var isHost = room.created_by === (currentUser && currentUser.id);
    // Championship tables seat both players ready and hide the Ready control,
    // so the readiness gate only applies to ordinary waiting rooms.
    var canStart = room.status === 'waiting' && isHost && (!!room.championship_match || (roster.length >= 2 && unreadyCount === 0));
    var entryFee = Math.max(0, Number(room.entry_fee) || 0);
    var pool = entryFee * roster.length;
    $('online-room-mode').textContent = modeLabel(room.mode) + ' · ' + room.capacity + ' seats' + (room.championship_match ? ' · Championship bracket' : entryFee ? ' · ' + entryFee.toLocaleString('en-US') + ' cloud coins each' : ' · free');
    $('online-room-status').textContent = room.championship_match
      ? room.status === 'active' ? 'Championship match in progress. The server validates the board; leaving counts as a forfeit and advances your opponent.' : room.status === 'completed' ? 'Championship match complete. Refresh your bracket for the next round or final result.' : room.status === 'cancelled' ? 'Championship match forfeited or cancelled. The remaining player may advance.' : 'Championship match · both players are seated and ready. The host starts the round; leaving now advances the opponent by forfeit.'
      : room.status === 'active'
      ? (room.matchState ? (room.mode === 'ludo_chess' && room.botSeat ? 'Guest Chess is active. The server makes computer replies; a human may claim the open seat at a committed turn boundary.' : room.mode === 'ludo_chess' ? 'Ludo Chess is active. Legal moves and match state are validated by the server.' : 'Online Classic match is active. Dice and moves are validated by the server.' + (entryFee ? ' · ' + pool.toLocaleString('en-US') + ' cloud coins are in the winner pool.' : '')) : 'This table predates the current online gameplay update. Create a new table to play online.')
      : room.status === 'completed' ? 'This table is complete.' + (entryFee ? ' The full ' + pool.toLocaleString('en-US') + '-coin pool has been settled to the winner.' : '') : room.status === 'cancelled' ? 'This table was cancelled.' + (entryFee ? ' Escrowed entry fees were returned.' : '')
        : roster.length < 2 ? 'Waiting for players · ' + roster.length + '/2 minimum players joined; ' + readyCount + ' ready.' + (entryFee ? ' Each player pays ' + entryFee.toLocaleString('en-US') + ' cloud coins when the host starts; current pool: ' + pool.toLocaleString('en-US') + '.' : '')
          : unreadyCount ? roster.length + ' players joined · ' + readyCount + '/' + roster.length + ' ready. The host can start when everyone is ready.' + (entryFee ? ' Each player pays ' + entryFee.toLocaleString('en-US') + ' cloud coins when the host starts; current pool: ' + pool.toLocaleString('en-US') + '.' : '')
            : roster.length + ' players joined · everyone is ready. The host can start the table.' + (entryFee ? ' Each player pays ' + entryFee.toLocaleString('en-US') + ' cloud coins when the host starts; current pool: ' + pool.toLocaleString('en-US') + '.' : '');
    var turnSummary = window.OnlineClassicRoomSummary ? window.OnlineClassicRoomSummary.describe(room, currentUser && currentUser.id) : '';
    var turnSummaryLine = $('online-classic-turn-summary');
    if (turnSummaryLine) {
      turnSummaryLine.classList.toggle('hidden', !turnSummary);
      if (turnSummaryLine.textContent !== turnSummary) turnSummaryLine.textContent = turnSummary;
    }
    $('online-invite-code').value = room.inviteCode || '';
    var startButton = $('online-start-room');
    startButton.classList.toggle('hidden', room.status !== 'waiting' || !isHost);
    startButton.textContent = room.championship_match ? 'Start Championship match' : 'Start table';
    startButton.disabled = !canStart;
    startButton.title = canStart ? 'Start the table.' : room.status !== 'waiting' ? '' : roster.length < 2 ? 'At least two players must join before the match can start.' : unreadyCount ? 'Every player must be ready before the match can start.' : '';
    startButton.setAttribute('aria-describedby', 'online-room-status');
    $('online-ready').classList.toggle('hidden', room.status !== 'waiting' || !!room.championship_match);
    $('online-ready').textContent = room.myReady ? 'Mark not ready' : 'Ready';
    $('online-ready').setAttribute('aria-pressed', String(!!room.myReady));
    $('online-room-roster').replaceChildren();
    room.roster.forEach(function (member) {
      var item = document.createElement('li');
      var playerName = document.createElement('b');
      playerName.textContent = member.displayName || member.handle || 'Player';
      var playerState = document.createElement('small');
      playerState.textContent = 'Seat ' + (Number(member.seat) + 1) + ' · ' + (member.isBot ? 'Server computer · open to a human' : member.ready ? 'Ready' : 'Not ready') + (member.role === 'host' ? ' · Host' : '');
      item.append(playerName, playerState);
      $('online-room-roster').appendChild(item);
    });
    $('online-chess-resume').classList.toggle('hidden', !(room.mode === 'ludo_chess' && room.matchState && room.matchState.state && chessPlayViewDismissed));
    renderMatch();
  }
  function chessPlayerName(room, seat) {
    var member = room.roster.find(function (candidate) { return Number(candidate.seat) === Number(seat); });
    return (member && (member.displayName || member.handle)) || 'Player';
  }
  function chessSeatName(room, seat) {
    return (Number(seat) === 0 ? 'Red' : 'Blue') + ' · ' + chessPlayerName(room, seat);
  }
  function renderChessNewRoomAction(state, room) {
    var completed = !!(room && room.mode === 'ludo_chess' && state && state.phase === 'over');
    var button = $('online-chess-new-room');
    var anonymous = isAnonymousUser();
    button.classList.toggle('hidden', !completed);
    button.disabled = !client || !currentUser || !!createNewChessRoom.pending || guestChessBusy;
    button.textContent = createNewChessRoom.pending || guestChessBusy ? 'Creating Chess room…'
      : anonymous ? 'Start another guest Chess game' : 'Create another Chess room';
    button.setAttribute('aria-busy', String(!!createNewChessRoom.pending || guestChessBusy));
    var note = $('online-chess-next-game-note');
    note.classList.toggle('hidden', !completed);
    note.textContent = anonymous
      ? 'Starts a fresh server guest Chess game against the computer. This game stays finished.'
      : "Creates a fresh two-player invite room. Share its link to play again; this game's result stays in your history.";
  }
  function initializeChessNewRoomActions() {
    var actions = $('online-chess-actions');
    if (!actions || $('online-chess-new-room')) return;
    var button = document.createElement('button');
    button.id = 'online-chess-new-room';
    button.className = 'btn primary hidden';
    button.type = 'button';
    button.textContent = 'Create another Chess room';
    button.setAttribute('aria-busy', 'false');
    button.setAttribute('aria-describedby', 'online-chess-next-game-note');
    button.addEventListener('click', createNewChessRoom);
    var note = document.createElement('p');
    note.id = 'online-chess-next-game-note';
    note.className = 'online-mode-note hidden';
    note.textContent = "Creates a fresh two-player invite room. Share its link to play again; this game's result stays in your history.";
    actions.appendChild(button);
    actions.insertAdjacentElement('afterend', note);
  }
  function renderChessDrawControls(state, room, isSynchronized) {
    renderChessNewRoomAction(state, room);
    var offer = room.matchState && room.matchState.draw_offer || null;
    var member = room.roster.find(function (candidate) { return candidate.user_id === (currentUser && currentUser.id); });
    var isActive = room.status === 'active' && state.phase === 'active';
    var isOfferer = !!(offer && member && Number(offer.offered_by) === Number(member.seat));
    var hasOffer = !!offer;
    var canAct = isActive && isSynchronized && !pendingMatchAction;
    if (room.botSeat) {
      ['online-chess-offer-draw', 'online-chess-withdraw-draw', 'online-chess-accept-draw', 'online-chess-decline-draw']
        .forEach(function (id) { $(id).classList.add('hidden'); $(id).disabled = true; });
      $('online-chess-draw-status').textContent = 'Draw offers are unavailable while the computer seat is open. A human takeover enables normal draw offers.';
      return;
    }
    $('online-chess-offer-draw').classList.toggle('hidden', !isActive || hasOffer || !!pendingMatchAction);
    $('online-chess-withdraw-draw').classList.toggle('hidden', !isActive || !isOfferer);
    $('online-chess-accept-draw').classList.toggle('hidden', !isActive || !hasOffer || isOfferer);
    $('online-chess-decline-draw').classList.toggle('hidden', !isActive || !hasOffer || isOfferer);
    ['online-chess-offer-draw', 'online-chess-withdraw-draw', 'online-chess-accept-draw', 'online-chess-decline-draw']
      .forEach(function (id) { $(id).disabled = !canAct; });
    var message;
    if (!isActive) message = 'Draw offers are available only while the game is active.';
    else if (!hasOffer) message = 'Either player may offer a draw. A completed move clears any pending offer.';
    else if (isOfferer) message = 'Your draw offer is pending. You may withdraw it; either player may also continue with a move.';
    else message = chessSeatName(room, Number(offer.offered_by)) + ' offered a draw. Accept, decline, or make a move; a completed move clears the offer.';
    $('online-chess-draw-status').textContent = message;
  }
  function chessResultLabel(state, room) {
    var labels = {
      checkmate: 'Checkmate', stalemate: 'Stalemate · draw', draw_seventy_five_moves: 'Draw · 75-move rule',
      draw_fivefold_repetition: 'Draw · fivefold repetition', draw_insufficient_material: 'Draw · insufficient material',
      draw_fifty_move_claim: 'Draw · 50-move claim', draw_threefold_claim: 'Draw · threefold repetition claim',
      draw_agreement: 'Draw · by agreement', resignation: 'Resignation'
    };
    var text = labels[state.result] || 'Game complete';
    return state.winner === 0 || state.winner === 1 ? text + ' · ' + chessSeatName(room, state.winner) + ' wins' : text;
  }
  function chessStateAnnouncement(state, room, previousState, previousOffer, currentOffer) {
    if (window.SFX && typeof window.SFX.incomingChessMove === 'function') {
      window.SFX.incomingChessMove(previousState, state, room, currentUser && currentUser.id);
    }
    if (state.phase === 'over') return chessResultLabel(state, room);
    if (currentOffer && !previousOffer) return 'Draw offer from ' + chessSeatName(room, Number(currentOffer.offered_by)) + '. ' + chessSeatName(room, state.turn) + ' to move.';
    if (previousOffer && !currentOffer && previousState && JSON.stringify(previousState.last_move) === JSON.stringify(state.last_move)) {
      return 'The draw offer was withdrawn or declined. ' + chessSeatName(room, state.turn) + ' to move.';
    }
    var last = state.last_move;
    if (!last || !window.LudoChess) return chessSeatName(room, state.turn) + ' to move.';
    var chess = window.LudoChess;
    var mover = 1 - Number(state.turn);
    var message = chessSeatName(room, mover) + ' moved from ' + chess.coord(Number(last.from)) + ' to ' + chess.coord(Number(last.to));
    if (last.capture) message += ' and captured a piece';
    if (last.promotion) message += ' and promoted a pawn';
    if (state.check) message += ' and gave check';
    message += '. ' + chessSeatName(room, state.turn) + ' to move.';
    return message;
  }
  function chessMoveHistory(state, room, version) {
    var roomId = room && room.id || '';
    if (chessMoveHistoryCache.roomId === roomId && chessMoveHistoryCache.version === version) return chessMoveHistoryCache;
    var chess = window.LudoChess, derived = chess && chess.movesFromPositionHistory ? chess.movesFromPositionHistory(state) : { complete: false, moves: [], reason: 'Complete server move history is unavailable.' };
    var rows = [], captures = [];
    derived.moves.forEach(function (entry) {
      var row = rows.find(function (candidate) { return candidate.number === entry.number; });
      if (!row) { row = { number: entry.number, red: '', blue: '' }; rows.push(row); }
      row[entry.color === 0 ? 'red' : 'blue'] = derived.complete ? entry.san : entry.coordinate;
      if (entry.capture && entry.capturedPiece) captures.push({ by: entry.color, piece: entry.capturedPiece });
    });
    if (!derived.moves.length && state && state.last_move && chess) {
      var last = state.last_move, lastMover = 1 - Number(state.turn);
      var lastNumber = Math.max(1, (Number(state.fullmove) || 1) - (lastMover === 1 ? 1 : 0));
      var fallback = { number: lastNumber, red: '', blue: '' };
      fallback[lastMover === 0 ? 'red' : 'blue'] = chess.coord(Number(last.from)) + (last.capture || last.en_passant ? '×' : '–') + chess.coord(Number(last.to)) + (last.promotion ? '=' + String(last.promotion).toUpperCase() : '') + (state.result === 'checkmate' ? '#' : state.check ? '+' : '');
      rows.push(fallback);
    }
    rows.sort(function (a, b) { return a.number - b.number; });
    chessMoveHistoryCache = { roomId: roomId, version: version, rows: rows, captures: captures, complete: !!derived.complete, reason: derived.reason || '' };
    return chessMoveHistoryCache;
  }
  function renderChessMoveHistory(state, room, version) {
    var list = $('online-chess-move-list'), empty = $('online-chess-move-empty'), history = chessMoveHistory(state, room, version), rows = history.rows;
    var count = rows.reduce(function (total, row) { return total + (row.red ? 1 : 0) + (row.blue ? 1 : 0); }, 0);
    $('online-chess-history-notation').textContent = history.complete ? 'Standard algebraic notation (SAN)' : 'Coordinate notation · incomplete server history';
    list.setAttribute('aria-label', history.complete ? 'Move list in standard algebraic chess notation' : 'Verified coordinate moves; the full move history is unavailable');
    $('online-chess-copy-pgn').disabled = !history.complete;
    $('online-chess-download-pgn').disabled = !history.complete;
    $('online-chess-copy-pgn').title = history.complete ? 'Copy the verified complete game as PGN.' : 'PGN export requires a complete, verifiable server move history.';
    $('online-chess-download-pgn').title = history.complete ? 'Download the verified complete game as a PGN file.' : 'PGN export requires a complete, verifiable server move history.';
    $('online-chess-pgn-status').textContent = history.complete
      ? (count ? 'PGN ready · full server history verified.' : 'PGN ready · Red moves first.')
      : (history.reason || 'PGN unavailable because the server did not provide a complete move history.');
    list.replaceChildren();
    rows.forEach(function (row, index) {
      if (!row || (!row.red && !row.blue)) return;
      var item = document.createElement('li'); item.className = index === rows.length - 1 ? 'is-latest' : '';
      var number = document.createElement('span'); number.className = 'chess-move-number'; number.textContent = String(row.number) + '.';
      var red = document.createElement('span'); red.className = 'red-move'; red.textContent = row.red || '—';
      var blue = document.createElement('span'); blue.className = 'blue-move'; blue.textContent = row.blue || '—';
      item.append(number, red, blue);
      if (index === rows.length - 1) item.setAttribute('aria-current', 'step');
      list.appendChild(item);
    });
    $('online-chess-move-count').textContent = count + (count === 1 ? ' move' : ' moves');
    if (!count) empty.textContent = history.complete ? 'No moves yet. Red makes the first move.' : 'No complete move could be verified. PGN export is unavailable.';
    empty.classList.toggle('hidden', count > 0);
    if (count > 0) list.scrollTop = list.scrollHeight;
  }
  function chessReviewTimeline(state, room, version) {
    var roomId = room && room.id || '';
    if (chessReviewCache.roomId === roomId && chessReviewCache.version === version && chessReviewCache.timeline) return chessReviewCache.timeline;
    var timeline = window.OnlineChessReview && window.OnlineChessReview.createTimeline
      ? window.OnlineChessReview.createTimeline(state, window.LudoChess)
      : { complete: false, positions: [], moves: [], reason: 'Position review is unavailable in this build.' };
    chessReviewCache = { roomId: roomId, version: version, timeline: timeline };
    return timeline;
  }
  function renderChessReview(state, room, version) {
    var timeline = chessReviewTimeline(state, room, version);
    var available = !!(timeline.complete && timeline.positions && timeline.positions.length > 1 && timeline.moves && timeline.moves.length === timeline.positions.length - 1);
    var start = $('online-chess-review-start'), previous = $('online-chess-review-previous');
    var next = $('online-chess-review-next'), live = $('online-chess-review-live');
    var status = $('online-chess-review-status');
    if (!available) {
      chessReviewIndex = null;
      start.disabled = true; previous.disabled = true; next.disabled = true; live.disabled = true;
      status.textContent = timeline.complete ? 'Play a move before reviewing earlier positions.' : 'Position review unavailable. ' + (timeline.reason || 'A complete, verified server history is required.');
      return { state: state, reviewing: false, timeline: timeline, index: 0 };
    }
    var lastIndex = timeline.positions.length - 1;
    if (chessReviewIndex !== null) chessReviewIndex = Math.max(0, Math.min(lastIndex, Number(chessReviewIndex) || 0));
    var reviewing = chessReviewIndex !== null;
    var index = reviewing ? chessReviewIndex : lastIndex;
    var move = index > 0 ? timeline.moves[index - 1] : null;
    var moveLabel = move ? String(move.number) + (Number(move.color) === 1 ? '… ' : '. ') + (move.san || move.coordinate) : '';
    if (!reviewing) status.textContent = moveLabel ? 'Live server position · after ' + moveLabel + '.' : 'Live server position.';
    else if (index === 0) status.textContent = 'Reviewing the starting position · position 1 of ' + timeline.positions.length + '.';
    else status.textContent = 'Reviewing after ' + moveLabel + ' · position ' + (index + 1) + ' of ' + timeline.positions.length + '.';
    start.disabled = index === 0;
    previous.disabled = index === 0;
    next.disabled = !reviewing || index >= lastIndex;
    live.disabled = !reviewing;
    return { state: reviewing ? timeline.positions[index] : state, reviewing: reviewing, timeline: timeline, index: index };
  }
  function navigateChessReview(action) {
    if (!currentRoom || currentRoom.mode !== 'ludo_chess' || !currentRoom.matchState || !currentRoom.matchState.state) return;
    var timeline = chessReviewTimeline(currentRoom.matchState.state, currentRoom, currentRoom.matchState.version);
    if (!timeline.complete || !timeline.positions || timeline.positions.length < 2) return;
    var lastIndex = timeline.positions.length - 1;
    var index = chessReviewIndex === null ? lastIndex : Number(chessReviewIndex);
    if (action === 'live') chessReviewIndex = null;
    else if (action === 'start') chessReviewIndex = 0;
    else if (action === 'previous') chessReviewIndex = Math.max(0, index - 1);
    else if (action === 'next') chessReviewIndex = Math.min(lastIndex, index + 1);
    renderMatch();
  }
  function downloadChessPgn(pgn, clipboardFallback) {
    if (typeof Blob !== 'function' || !window.URL || typeof window.URL.createObjectURL !== 'function') throw new Error('File export is unavailable in this browser.');
    var blob = new Blob([pgn], { type: 'application/vnd.chess-pgn; charset=utf-8' });
    var url = window.URL.createObjectURL(blob), link = document.createElement('a');
    var roomName = String(currentRoomId || 'game').replace(/[^a-z0-9_-]/gi, '-');
    link.href = url; link.download = 'ludo-chess-' + roomName + '.pgn'; link.hidden = true;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(function () { window.URL.revokeObjectURL(url); }, 1000);
    $('online-chess-pgn-status').textContent = clipboardFallback ? 'Clipboard access was unavailable; the PGN file was downloaded.' : 'PGN file downloaded.';
  }
  function currentVerifiedChessPgn() {
    if (!currentRoom || !currentRoom.matchState || !currentRoom.matchState.state || !window.LudoChess) return null;
    var state = currentRoom.matchState.state;
    var history = chessMoveHistory(state, currentRoom, currentRoom.matchState.version);
    if (!history.complete) {
      $('online-chess-pgn-status').textContent = history.reason || 'PGN export requires a complete, verifiable server move history.';
      return null;
    }
    return window.LudoChess.exportPgn(state, { red: chessPlayerName(currentRoom, 0), blue: chessPlayerName(currentRoom, 1) });
  }
  function downloadCurrentChessPgn() {
    try {
      var pgn = currentVerifiedChessPgn();
      if (!pgn) return;
      downloadChessPgn(pgn, false);
    } catch (error) {
      $('online-chess-pgn-status').textContent = 'PGN download unavailable: ' + errorText(error);
    }
  }
  function copyChessPgn() {
    try {
      var pgn = currentVerifiedChessPgn();
      if (!pgn) return;
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return downloadChessPgn(pgn, true);
      navigator.clipboard.writeText(pgn).then(function () {
        $('online-chess-pgn-status').textContent = 'PGN copied to clipboard.';
      }).catch(function () { try { downloadChessPgn(pgn, true); } catch (error) { $('online-chess-pgn-status').textContent = 'PGN could not be copied or downloaded: ' + errorText(error); } });
    } catch (error) {
      $('online-chess-pgn-status').textContent = 'PGN export unavailable: ' + errorText(error);
    }
  }
  function renderCapturedPieces(captures, capturingSeat, targetId) {
    var target = $(targetId), glyphs = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }, counts = {}, total = 0;
    target.replaceChildren();
    (captures || []).forEach(function (capture) {
      if (Number(capture.by) !== Number(capturingSeat)) return;
      var piece = String(capture.piece || ''), type = piece.toLowerCase();
      if (!glyphs[type]) return;
      var key = (piece === piece.toUpperCase() ? 'red-' : 'blue-') + type;
      counts[key] = (counts[key] || 0) + 1; total++;
    });
    ['red-', 'blue-'].forEach(function (side) {
      ['q', 'r', 'b', 'n', 'p'].forEach(function (type) {
        var count = counts[side + type];
        if (!count) return;
        var colorName = side === 'red-' ? 'Red' : 'Blue';
        var token = document.createElement('span'); token.className = 'chess-captured-piece ' + (side === 'red-' ? 'red-piece' : 'blue-piece');
        token.textContent = glyphs[type] + (count > 1 ? ' ×' + count : '');
        token.setAttribute('aria-label', count + ' captured ' + colorName.toLowerCase() + ' ' + (count === 1 ? window.LudoChess.pieceName(type) : window.LudoChess.pieceName(type) + 's'));
        target.appendChild(token);
      });
    });
    if (!total) target.textContent = '—';
    target.setAttribute('aria-label', total ? total + ' captured pieces' : 'No pieces captured yet');
  }
  function setChessPlayScreen(open) {
    var playScreen = $('online-chess-screen'), roomCard = $('online-room-card'), panel = $('online-match-panel');
    var connection = $('online-room-connection'), leave = $('online-leave-room'), retry = $('online-match-retry');
    var network = $('online-chess-network'), headerActions = $('online-chess-header-actions'), roomHeaderActions = roomCard.querySelector('.online-room-actions');
    var onlineBody = playScreen.parentNode.querySelector('.online-body'), onlineTopbar = playScreen.parentNode.querySelector('.online-topbar');
    var entering = open && playScreen.classList.contains('hidden');
    if (open) {
      playScreen.appendChild(panel); network.appendChild(connection); headerActions.appendChild(leave); $('online-chess-actions').appendChild(retry);
      playScreen.classList.remove('hidden'); playScreen.setAttribute('aria-hidden', 'false');
      onlineBody.setAttribute('aria-hidden', 'true'); onlineTopbar.setAttribute('aria-hidden', 'true');
      if (entering) $('online-chess-screen-title').focus({ preventScroll: true });
    } else {
      roomCard.appendChild(panel); roomCard.insertBefore(connection, $('online-invite-code').parentNode);
      roomHeaderActions.appendChild(leave); $('online-match-actions').appendChild(retry);
      playScreen.classList.add('hidden'); playScreen.setAttribute('aria-hidden', 'true');
      onlineBody.removeAttribute('aria-hidden'); onlineTopbar.removeAttribute('aria-hidden');
    }
  }
  function createNewChessRoom() {
    var state = currentRoom && currentRoom.matchState && currentRoom.matchState.state;
    if (!client || !currentUser || !currentRoom || currentRoom.mode !== 'ludo_chess' || !state || state.phase !== 'over' || createNewChessRoom.pending) return;
    if (isAnonymousUser()) { startOnlineGuestChess(); return; }
    createNewChessRoom.pending = true;
    renderMatch();
    announce('Creating a fresh two-player Chess invite room…');
    callRpc('create_room', { p_mode: 'ludo_chess', p_capacity: 2 })
      .then(function (result) { return attachRoom(result); })
      .then(function () {
        if (currentRoom && currentRoom.mode === 'ludo_chess' && currentRoom.status === 'waiting') {
          announce('New Chess room created. Copy the invite link to share it.');
        }
      })
      .catch(function (error) { announce('Could not create a new Chess room: ' + errorText(error), true); })
      .finally(function () {
        createNewChessRoom.pending = false;
        renderMatch();
      });
  }
  function stageDrawClaimByMove(move, state, isMyTurn) {
    if (!window.LudoChess || window.LudoChess.canClaimDraw(state) || !currentRoom || !currentRoom.matchState) return false;
    var result = window.LudoChess.claimableDrawByMove(state, move);
    if (!result) return false;
    pendingChessDrawClaim = {
      roomId: currentRoomId,
      version: Number(currentRoom.matchState.version),
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      result: result
    };
    renderChessBoard(state, currentRoom, isMyTurn);
    announce('This move would allow a ' + (result === 'draw_fifty_move_claim' ? '50-move' : 'threefold-repetition') + ' draw claim. Claim the draw or play the move instead.');
    return true;
  }
  function chooseChessSquare(index, state, isMyTurn) {
    if (!isMyTurn || chessReviewIndex !== null || state.phase !== 'active' || pendingMatchAction || pendingChessPromotion || roomConnectionState !== 'connected' || !window.LudoChess) return;
    pendingChessDrawClaim = null;
    var matching = selectedChessMoves.find(function (move) { return move.to === index; });
    if (selectedChessSquare >= 0 && matching) {
      if (matching.promotion) {
        pendingChessPromotion = { from: selectedChessSquare, to: index };
        renderChessBoard(state, currentRoom, isMyTurn);
      } else {
        if (stageDrawClaimByMove({ from: selectedChessSquare, to: index, promotion: matching.promotion || null }, state, isMyTurn)) return;
        var args = { p_from: selectedChessSquare, p_to: index, p_promotion: null };
        selectedChessSquare = -1; selectedChessMoves = [];
        submitMatchAction('ludo_chess_move', args);
      }
      return;
    }
    var piece = state.board[index];
    if (piece !== '.' && window.LudoChess.colorOf(piece) === Number(state.turn)) {
      selectedChessSquare = index;
      selectedChessMoves = window.LudoChess.legalMoves(state, index);
    } else {
      selectedChessSquare = -1;
      selectedChessMoves = [];
    }
    renderChessBoard(state, currentRoom, isMyTurn);
  }
  var chessCelebrated = '';
  /** v1.6.3: the Gulaab Camel trots to the winning chess player's card (decisive results only). */
  function celebrateChessWin(state, room) {
    if (!window.CamelCelebration || state.phase !== 'over' || (state.winner !== 0 && state.winner !== 1)) return;
    var key = (room && room.id) + '|' + state.winner + '|' + (state.fullmove || 0) + '|' + (state.result || '');
    if (chessCelebrated === key) return;
    chessCelebrated = key;
    setTimeout(function () {
      var card = $(state.winner === 0 ? 'online-chess-red' : 'online-chess-blue');
      if (!card) return;
      try {
        window.CamelCelebration.play({ target: card, anchor: card.querySelector('.chess-player-mark') || card, color: state.winner === 0 ? '#e5484d' : '#3b82f6', seat: 'chess-' + state.winner });
      } catch (error) { /* cosmetic only */ }
    }, 60);
  }
  function renderChessBoard(state, room, isMyTurn, reviewMode) {
    var chess = window.LudoChess;
    if (!chess || !state || typeof state.board !== 'string' || state.board.length !== 64) return;
    if (pendingChessDrawClaim && (!room || pendingChessDrawClaim.roomId !== room.id || !room.matchState || pendingChessDrawClaim.version !== Number(room.matchState.version))) pendingChessDrawClaim = null;
    var board = $('online-chess-board');
    board.setAttribute('aria-readonly', String(!!reviewMode));
    var myMember = room && Array.isArray(room.roster) ? room.roster.find(function (member) { return member.user_id === (currentUser && currentUser.id); }) : null;
    var flipped = !!(myMember && Number(myMember.seat) === 1);
    var activeSquare = board.contains(document.activeElement) ? Number(document.activeElement.dataset.square) : -1;
    var restoreFocus = Number.isInteger(activeSquare) && activeSquare >= 0 && activeSquare < 64;
    var focusIndex = restoreFocus ? activeSquare : (selectedChessSquare >= 0 ? selectedChessSquare : (state.last_move && Number.isInteger(state.last_move.to) ? state.last_move.to : (flipped ? 63 : 0)));
    var chars = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚', P: '♙', N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔' };
    board.setAttribute('aria-label', 'Ludo Chess board, ' + (flipped ? 'Blue' : 'Red') + ' side at bottom');
    if (!isMyTurn || state.phase !== 'active' || pendingMatchAction) {
      selectedChessSquare = -1; selectedChessMoves = [];
      if (!reviewMode) pendingChessPromotion = null;
    }
    $('online-chess-red').classList.toggle('is-turn', state.phase === 'active' && Number(state.turn) === 0);
    $('online-chess-blue').classList.toggle('is-turn', state.phase === 'active' && Number(state.turn) === 1);
    var redName = chessPlayerName(room, 0), blueName = chessPlayerName(room, 1);
    $('online-chess-red-name').textContent = redName;
    $('online-chess-blue-name').textContent = blueName;
    $('online-chess-red-role').textContent = 'Red pieces · ' + (myMember && Number(myMember.seat) === 0 ? 'you' : 'opponent');
    $('online-chess-blue-role').textContent = 'Blue pieces · ' + (myMember && Number(myMember.seat) === 1 ? 'you' : 'opponent');
    if (!reviewMode) {
      $('online-chess-status').textContent = state.phase === 'over'
        ? chessResultLabel(state, room)
        : chessSeatName(room, state.turn) + (isMyTurn ? ' · your move' : ' · waiting for their move') + (state.check ? ' · Check!' : '') + (pendingChessDrawClaim ? ' · choose whether to claim or play the intended move' : '');
      $('online-chess-result').textContent = state.phase === 'over'
        ? chessResultLabel(state, room) + '. Match saved to online history.'
        : pendingChessDrawClaim
          ? 'This intended move reaches a claimable draw. Claiming ends the game before the move; choose Play intended move to continue instead.'
          : 'Standard chess rules · Red moves first · Select a piece, then a highlighted square.';
    }
    celebrateChessWin(state, room);
    var claimButton = $('online-chess-claim-draw');
    claimButton.textContent = pendingChessDrawClaim ? 'Claim draw by intended move' : 'Claim draw';
    claimButton.classList.toggle('hidden', !!reviewMode || state.phase !== 'active' || !isMyTurn || pendingMatchAction || (!pendingChessDrawClaim && !chess.canClaimDraw(state)));
    $('online-chess-play-claimable-move').classList.toggle('hidden', !!reviewMode || state.phase !== 'active' || !isMyTurn || pendingMatchAction || !pendingChessDrawClaim);
    $('online-chess-resign').classList.toggle('hidden', !!reviewMode || state.phase !== 'active' || !!pendingMatchAction);
    $('online-chess-promotion').classList.toggle('hidden', !!reviewMode || !pendingChessPromotion || !!pendingMatchAction);
    board.replaceChildren();
    for (var row = 0; row < 8; row++) {
      var rowElement = document.createElement('div');
      rowElement.className = 'online-chess-row';
      rowElement.setAttribute('role', 'row'); rowElement.setAttribute('aria-rowindex', String(row + 1));
      for (var col = 0; col < 8; col++) {
        var index = flipped ? (7 - row) * 8 + (7 - col) : row * 8 + col, piece = state.board[index];
        var cell = document.createElement('button');
        cell.type = 'button'; cell.setAttribute('role', 'gridcell'); cell.dataset.square = String(index);
        cell.tabIndex = index === focusIndex ? 0 : -1;
        cell.setAttribute('aria-colindex', String(col + 1));
        cell.setAttribute('aria-selected', String(selectedChessSquare === index));
        cell.setAttribute('aria-disabled', String(!!reviewMode || !isMyTurn || state.phase !== 'active' || !!pendingMatchAction || roomConnectionState !== 'connected'));
        cell.className = 'online-chess-square ' + ((row + col) % 2 ? 'dark' : 'light');
        var checkedKing = state.check ? state.board.indexOf(Number(state.turn) === 0 ? 'K' : 'k') : -1;
        if (index === checkedKing) cell.classList.add('is-check');
        if (selectedChessSquare === index) cell.classList.add('is-selected');
        var legal = selectedChessMoves.find(function (move) { return move.to === index; });
        if (legal) { cell.classList.add('is-legal'); if (state.board[index] !== '.' || legal.enPassant) cell.classList.add('is-capture'); }
        if (state.last_move && (state.last_move.from === index || state.last_move.to === index)) cell.classList.add(state.last_move.from === index ? 'last-from' : 'last-to');
        var label = piece === '.' ? 'Empty square' : (window.LudoChess.colorOf(piece) === 0 ? 'Red ' : 'Blue ') + chess.pieceName(piece);
        cell.setAttribute('aria-label', label + ' on ' + chess.coord(index) + ((selectedChessSquare === index) ? ', selected' : '') + (legal ? ', legal destination' : '') + (index === checkedKing ? ', in check' : ''));
        if (col === 0) {
          var rank = document.createElement('span'); rank.className = 'square-coord rank-coord'; rank.textContent = chess.coord(index).charAt(1); cell.appendChild(rank);
        }
        if (row === 7) {
          var file = document.createElement('span'); file.className = 'square-coord file-coord'; file.textContent = chess.coord(index).charAt(0); cell.appendChild(file);
        }
        if (piece !== '.') {
          var glyph = document.createElement('span'); glyph.className = 'online-chess-piece ' + (window.LudoChess.colorOf(piece) === 0 ? 'red-piece' : 'blue-piece');
          glyph.textContent = chars[piece]; glyph.setAttribute('aria-hidden', 'true'); cell.appendChild(glyph);
        }
        cell.addEventListener('focus', function (focusedCell) { return function () {
          board.querySelectorAll('[data-square]').forEach(function (square) { square.tabIndex = square === focusedCell ? 0 : -1; });
        }; }(cell));
        cell.addEventListener('click', function (squareIndex) { return function () { chooseChessSquare(squareIndex, state, isMyTurn); }; }(index));
        cell.addEventListener('keydown', function (squareRow, squareCol) { return function (event) {
          var directions = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
          var delta = directions[event.key];
          if (!delta) return;
          event.preventDefault();
          var nextRow = squareRow + delta[0], nextCol = squareCol + delta[1];
          if (nextRow < 0 || nextRow > 7 || nextCol < 0 || nextCol > 7) return;
          var nextSquare = flipped ? (7 - nextRow) * 8 + (7 - nextCol) : nextRow * 8 + nextCol;
          var nextCell = board.querySelector('[data-square="' + nextSquare + '"]');
          if (nextCell) nextCell.focus();
        }; }(row, col));
        rowElement.appendChild(cell);
      }
      board.appendChild(rowElement);
    }
    if (restoreFocus) {
      var focusTarget = board.querySelector('[data-square="' + focusIndex + '"]');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    }
  }
  var onlineTurnExpiryRetryTimer = null;
  var onlineTurnExpiryRetryKey = '';
  var onlineTurnExpiryRetryAttempt = 0;
  var onlineTurnExpiryInFlight = null;
  function onlineTurnExpirySnapshot() {
    var room = currentRoom;
    var state = room && room.matchState && room.matchState.state;
    var turn = Number(state && state.turn);
    var deadline = Number(state && state.turn_deadline) || 0;
    if (!room || room.id !== currentRoomId || room.mode !== 'classic' || room.status !== 'active' ||
        !state || state.phase === 'over' || !Number.isInteger(turn) || deadline <= 0) return null;
    return { roomId: room.id, turn: turn, deadline: deadline, key: room.id + ':' + turn + ':' + deadline };
  }
  function onlineTurnExpiryStillCurrent(snapshot) {
    var current = onlineTurnExpirySnapshot();
    return !!(current && snapshot && current.key === snapshot.key);
  }
  function clearOnlineTurnExpiryRetry(key) {
    if (key && onlineTurnExpiryRetryKey !== key) return;
    if (onlineTurnExpiryRetryTimer) window.clearTimeout(onlineTurnExpiryRetryTimer);
    onlineTurnExpiryRetryTimer = null;
    onlineTurnExpiryRetryKey = '';
    onlineTurnExpiryRetryAttempt = 0;
  }
  function isTransientTurnExpiryError(error) {
    var code = String(error && error.code || '');
    var status = Number(error && (error.status || error.statusCode));
    return [408, 429, 500, 502, 503, 504].indexOf(status) >= 0 ||
      ['408', '429', '500', '502', '503', '504'].indexOf(code) >= 0 ||
      /network|fetch|timed? ?out|connection|temporarily unavailable|econnreset|failed to load/i.test(errorText(error));
  }
  function scheduleOnlineTurnExpiryRetry(snapshot) {
    if (!onlineTurnExpiryStillCurrent(snapshot)) {
      clearOnlineTurnExpiryRetry(snapshot && snapshot.key);
      return;
    }
    var attempt = onlineTurnExpiryRetryKey === snapshot.key ? onlineTurnExpiryRetryAttempt + 1 : 1;
    onlineTurnExpiryRetryKey = snapshot.key;
    onlineTurnExpiryRetryAttempt = attempt;
    if (onlineTurnExpiryRetryTimer) window.clearTimeout(onlineTurnExpiryRetryTimer);
    var delay = Math.min(15000, 500 * Math.pow(2, Math.min(attempt - 1, 5)));
    onlineTurnExpiryRetryTimer = window.setTimeout(function () {
      onlineTurnExpiryRetryTimer = null;
      if (!onlineTurnExpiryStillCurrent(snapshot)) {
        clearOnlineTurnExpiryRetry(snapshot.key);
        return;
      }
      if (roomConnectionState !== 'connected') {
        scheduleOnlineTurnExpiryRetry(snapshot);
        return;
      }
      expireOnlineTurn();
    }, delay);
  }
  function expireOnlineTurn() {
    var snapshot = onlineTurnExpirySnapshot();
    if (!snapshot || !client) return;
    if (roomConnectionState !== 'connected') {
      scheduleOnlineTurnExpiryRetry(snapshot);
      return;
    }
    if (onlineTurnExpiryInFlight && onlineTurnExpiryInFlight.key === snapshot.key) return onlineTurnExpiryInFlight.promise;
    if (onlineTurnExpiryRetryKey === snapshot.key) clearOnlineTurnExpiryRetry(snapshot.key);
    var request;
    request = callRpc('expire_turn', { p_room_id: snapshot.roomId }).then(function (result) {
      var returnedState = result && result.state;
      var stillSameServerTurn = returnedState && returnedState.phase !== 'over' &&
        Number(returnedState.turn) === snapshot.turn && Number(returnedState.turn_deadline) === snapshot.deadline;
      if (result && result.expired === false && stillSameServerTurn) {
        return refreshRoom().then(function () {
          if (onlineTurnExpiryStillCurrent(snapshot)) scheduleOnlineTurnExpiryRetry(snapshot);
          else clearOnlineTurnExpiryRetry(snapshot.key);
        });
      }
      clearOnlineTurnExpiryRetry(snapshot.key);
      return refreshRoom();
    }).catch(function (error) {
      if (!/expire_turn|schema cache|Could not find the function|PGRST202/i.test(errorText(error))) {
        announce('Turn timer could not be applied: ' + errorText(error), true);
      }
      if (isTransientTurnExpiryError(error) && onlineTurnExpiryStillCurrent(snapshot)) scheduleOnlineTurnExpiryRetry(snapshot);
      else clearOnlineTurnExpiryRetry(snapshot.key);
    }).finally(function () {
      if (onlineTurnExpiryInFlight && onlineTurnExpiryInFlight.promise === request) onlineTurnExpiryInFlight = null;
    });
    onlineTurnExpiryInFlight = { key: snapshot.key, promise: request };
    return request;
  }
  function renderOnlineClassicControls(state, turnName, isMyTurn, isSynchronized, hasPendingAction, legalMoves) {
    var panel = $('online-classic-accessible-controls');
    var status = $('online-classic-accessible-status');
    var actions = $('online-classic-accessible-actions');
    var model = window.OnlineClassicControls.build(state, turnName, isMyTurn, isSynchronized, hasPendingAction, legalMoves);
    var hadFocus = actions.contains(document.activeElement);
    var focusedKey = hadFocus ? document.activeElement.dataset.onlineActionKey : '';
    panel.classList.toggle('hidden', !model.visible);
    status.textContent = model.status;
    actions.replaceChildren();
    model.actions.forEach(function (action) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn plate';
      button.textContent = action.label;
      button.setAttribute('aria-label', action.label);
      button.dataset.onlineActionKey = action.key;
      button.addEventListener('click', function () {
        if (action.type === 'roll') {
          submitMatchAction('roll_match', {});
          return;
        }
        var queue = Array.isArray(state.queue) ? state.queue : [];
        var queueIndex = queue.indexOf(action.value);
        if (queueIndex >= 0) submitMatchAction('move_match', { p_piece: action.piece, p_queue_index: queueIndex });
      });
      actions.appendChild(button);
    });
    if (hadFocus) {
      var replacement = Array.prototype.find.call(actions.children, function (button) { return button.dataset.onlineActionKey === focusedKey; });
      if (replacement) replacement.focus({ preventScroll: true });
      else status.focus({ preventScroll: true });
    }
  }
  var sharingClassicResult = false;
  function classicResultSummary(room) {
    var state = room && room.matchState && room.matchState.state;
    if (!room || room.mode !== 'classic' || !state || state.phase !== 'over' || !window.OnlineClassicResultShare) return '';
    return window.OnlineClassicResultShare.summarize(state, room.roster);
  }
  function updateClassicResultShare(room) {
    var actions = $('online-classic-result-share-actions');
    var button = $('online-classic-result-share-button');
    var status = $('online-classic-result-share-status');
    var manualCopy = $('online-classic-result-share-text');
    var summary = classicResultSummary(room);
    actions.classList.toggle('hidden', !summary);
    button.disabled = sharingClassicResult || !summary;
    if (!summary && !sharingClassicResult) {
      status.textContent = '';
      manualCopy.value = '';
      manualCopy.classList.add('hidden');
    }
  }
  function showManualResultCopy(summary, roomId) {
    if (!currentRoom || currentRoom.id !== roomId) return;
    var field = $('online-classic-result-share-text');
    field.value = summary;
    field.classList.remove('hidden');
    field.focus({ preventScroll: true });
    field.select();
    $('online-classic-result-share-status').textContent = 'Sharing and copying are unavailable. Select and copy the result below.';
  }
  function copyClassicResult(summary, roomId) {
    return Promise.resolve().then(function () {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('Clipboard access is unavailable.');
      return navigator.clipboard.writeText(summary);
    }).then(function () {
      if (currentRoom && currentRoom.id === roomId) $('online-classic-result-share-status').textContent = 'Result copied to clipboard.';
    }).catch(function () { showManualResultCopy(summary, roomId); });
  }
  function shareClassicResult() {
    if (sharingClassicResult || !currentRoom) return;
    var summary = classicResultSummary(currentRoom);
    if (!summary) return;
    var roomId = currentRoom.id;
    var status = $('online-classic-result-share-status');
    var manualCopy = $('online-classic-result-share-text');
    sharingClassicResult = true;
    status.textContent = '';
    manualCopy.value = '';
    manualCopy.classList.add('hidden');
    updateClassicResultShare(currentRoom);
    var operation;
    if (typeof navigator.share === 'function') {
      try {
        operation = navigator.share({ title: 'Online Classic Ludo result', text: summary });
      } catch (error) {
        operation = Promise.reject(error);
      }
      operation = Promise.resolve(operation).then(function () {
        if (currentRoom && currentRoom.id === roomId) status.textContent = 'Result shared.';
      }).catch(function (error) {
        if (error && error.name === 'AbortError') {
          if (currentRoom && currentRoom.id === roomId) status.textContent = 'Share cancelled.';
          return;
        }
        return copyClassicResult(summary, roomId);
      });
    } else {
      operation = copyClassicResult(summary, roomId);
    }
    Promise.resolve(operation).catch(function () {
      showManualResultCopy(summary, roomId);
    }).finally(function () {
      sharingClassicResult = false;
      updateClassicResultShare(currentRoom);
    });
  }
  function renderMatch() {
    var room = currentRoom;
    var panel = $('online-match-panel');
    var nextClassicRoomButton = $('online-classic-next-room');
    nextClassicRoomButton.classList.add('hidden');
    nextClassicRoomButton.disabled = true;
    var record = room && room.matchState;
    var show = !!(room && (room.status === 'active' || room.status === 'completed') && record && record.state);
    if (window.OnlineClassicStandings) {
      window.OnlineClassicStandings.render($('online-classic-standings'), show && room.mode !== 'ludo_chess' ? record.state : null, room ? room.roster : [], currentUser && currentUser.id);
    }
    updateClassicResultShare(show && room.mode === 'classic' ? room : null);
    panel.classList.toggle('hidden', !show);
    $('online-classic-resume-actions').classList.add('hidden');
    if (!show) {
      clearMultiGraceExpiry();
      $('online-classic-accessible-controls').classList.add('hidden');
      $('online-chess-play').classList.add('hidden');
      $('online-chess-resume').classList.add('hidden');
      panel.classList.remove('is-chess-match');
      chessReviewIndex = null;
      setChessPlayScreen(false);
      chessAnnouncementRoomId = ''; chessAnnouncementVersion = null; chessAnnouncementState = null; chessAnnouncementDrawOffer = null; $('online-chess-announcement').textContent = '';
      if (classicTurnCue) classicTurnCue.reset();
      if (window.__cf && window.__cf.clearOnline) window.__cf.clearOnline();
      return;
    }
    var state = record.state;
    var isChess = room.mode === 'ludo_chess';
    var canResumeClassic = classicPlayViewDismissed && !isChess && !!state;
    $('online-classic-resume-actions').classList.toggle('hidden', !canResumeClassic);
    // Multi-seat scheduler is the sole grace-expiry timer: it reads each
    // member's disconnected_at, so an earlier seat is never masked by a
    // later state.grace entry, and it clears itself for chess/inactive/over.
    scheduleMultiSeatGraceExpiry(room);
    if (isChess) {
      if (classicTurnCue) classicTurnCue.reset();
      var nextChessVersion = Number(record.version);
      var nextDrawOffer = record.draw_offer || null;
      if (chessAnnouncementRoomId !== room.id) {
        chessAnnouncementRoomId = room.id; chessAnnouncementVersion = nextChessVersion; $('online-chess-announcement').textContent = '';
      } else if (Number.isFinite(nextChessVersion) && nextChessVersion > Number(chessAnnouncementVersion)) {
        $('online-chess-announcement').textContent = chessStateAnnouncement(state, room, chessAnnouncementState, chessAnnouncementDrawOffer, nextDrawOffer);
        chessAnnouncementVersion = nextChessVersion;
      }
      chessAnnouncementState = state;
      chessAnnouncementDrawOffer = nextDrawOffer;
    } else {
      chessAnnouncementRoomId = ''; chessAnnouncementVersion = null; $('online-chess-announcement').textContent = '';
      chessAnnouncementState = null; chessAnnouncementDrawOffer = null;
      chessReviewIndex = null;
    }
    panel.classList.toggle('is-chess-match', isChess);
    $('online-chess-resume').classList.toggle('hidden', !isChess || !chessPlayViewDismissed);
    setChessPlayScreen(isChess && !chessPlayViewDismissed);
    var isSynchronized = roomConnectionState === 'connected';
    var myMember = room.roster.find(function (member) { return member.user_id === (currentUser && currentUser.id); });
    var turnMember = room.roster.find(function (member) { return Number(member.seat) === Number(state.turn); });
    var isMyTurn = !!(myMember && Number(myMember.seat) === Number(state.turn));
    var turnName = turnMember ? turnMember.displayName || turnMember.handle || 'Player' : 'The current player';
    if (!isChess && classicTurnCue) {
      if (room.status === 'active') classicTurnCue.update(room.id, record.version, state, myMember ? Number(myMember.seat) : null);
      else classicTurnCue.reset();
    }
    $('online-match-version').textContent = 'Version ' + record.version;
    $('online-match-eyebrow').textContent = isChess ? 'LUDO CHESS · LIVE STATE' : 'ONLINE CLASSIC · LIVE STATE';
    $('online-match-heading').textContent = isChess ? (state.phase === 'over' ? 'Game complete' : 'Move ' + (state.fullmove || 1)) : (state.phase === 'over' ? (state.result === 'abandoned' ? 'Match abandoned' : 'Match complete') : 'Turn ' + ((state.turn_count || 0) + 1));
    $('online-match-turn').textContent = isChess
      ? (state.phase === 'over' ? chessResultLabel(state, room) : chessSeatName(room, state.turn) + (isMyTurn ? ' · your move' : ' · waiting for their move') + (state.check ? ' · check' : ''))
      : (state.phase === 'over' ? (state.result === 'abandoned'
        ? 'Match abandoned after reconnect grace expired. No winner was recorded.'
        : 'Match complete. Winner: ' + ((room.roster.find(function (member) { return member.seat === Number((state.ranking || [])[0]); }) || {}).displayName || '—'))
        : (turnMember ? turnMember.displayName || turnMember.handle || 'Player' : 'Player') + (isMyTurn ? ' · your turn' : ' · waiting for their turn') + (state.phase === 'move' ? ' · choose a legal token move' : ' · roll phase'));
    $('online-chess-play').classList.toggle('hidden', !isChess);
    ['online-match-dice', 'online-match-pieces', 'online-match-moves', 'online-classic-note', 'online-roll'].forEach(function (id) { $(id).classList.toggle('hidden', true); });
    if (!isChess) $('online-roll').classList.add('hidden');
    $('online-roll').disabled = !isSynchronized;
    $('online-match-retry').classList.toggle('hidden', !pendingMatchAction || pendingMatchAction.room_id !== currentRoomId);
    $('online-match-retry').disabled = !isSynchronized;
    var showNextClassicRoom = !isChess && state.phase === 'over' && room.status !== 'cancelled';
    nextClassicRoomButton.classList.toggle('hidden', !showNextClassicRoom);
    nextClassicRoomButton.disabled = creatingClassicNextRoom || !client || !currentUser;
    nextClassicRoomButton.textContent = creatingClassicNextRoom ? 'Creating invite room…' : 'Create another Classic room';
    $('online-chess-claim-draw').disabled = !isSynchronized;
    $('online-chess-play-claimable-move').disabled = !isSynchronized;
    $('online-chess-resign').disabled = !isSynchronized;
    $('online-chess-promotion').querySelectorAll('[data-promotion]').forEach(function (button) { button.disabled = !isSynchronized; });
    if (isChess) {
      $('online-classic-accessible-controls').classList.add('hidden');
      if (window.__cf && window.__cf.clearOnline) window.__cf.clearOnline();
      var review = renderChessReview(state, room, record.version);
      renderChessDrawControls(state, room, isSynchronized && !review.reviewing);
      renderChessMoveHistory(state, room, record.version);
      renderCapturedPieces(chessMoveHistoryCache.captures, 0, 'online-chess-red-captured');
      renderCapturedPieces(chessMoveHistoryCache.captures, 1, 'online-chess-blue-captured');
      renderChessBoard(review.state, room, isMyTurn && !review.reviewing, review.reviewing);
      return;
    }
    var lastRoll = state.last_roll;
    var queue = Array.isArray(state.queue) ? state.queue : [];
    $('online-match-dice').textContent = (lastRoll ? 'Last server die: seat ' + (Number(lastRoll.seat) + 1) + ' rolled ' + lastRoll.face + '. ' : '') +
      (queue.length ? 'Dice to use: ' + queue.join(' · ') : 'No pending dice.');
    var legalOnlineMoves = [];
    if (isMyTurn && state.phase === 'move' && !pendingMatchAction && window.LudoLogic && typeof window.LudoLogic.queueMoves === 'function') {
      var localView = { mode: 'classic', players: state.players, pieces: state.pieces, rules: state.rules, turn: Number(state.turn), phase: 'move', queue: queue, ranking: state.ranking || [], effects: [], capd: state.capd || [false, false, false, false], lk: null };
      legalOnlineMoves = window.LudoLogic.queueMoves(localView) || [];
    }
    renderOnlineClassicControls(state, turnName, isMyTurn, isSynchronized, !!(pendingMatchAction && pendingMatchAction.room_id === currentRoomId), legalOnlineMoves);
    var names = {};
    (room.roster || []).forEach(function (member) { names[Number(member.seat)] = member.displayName || member.handle || ('Seat ' + (Number(member.seat) + 1)); });
    // Per-seat grace: the reconnect banner names the player whose window
    // expires first, matching the multi-seat expiry scheduler, instead of
    // the newest disconnect recorded in state.grace. state.grace remains the
    // fallback when the roster window has already passed (expiry in flight)
    // or has not been reflected in the roster yet.
    var earliestGrace = earliestDisconnectedRoomMember(room);
    var liveGrace = earliestGrace && earliestGrace.until > Date.now()
      ? { seat: earliestGrace.seat, until: earliestGrace.until }
      : (state.grace || null);
    if (window.__cf) {
      var classicView = {
        state: state,
        mySeat: myMember ? Number(myMember.seat) : Number(state.turn),
        names: names,
        deadline: Number(state.turn_deadline) || 0,
        grace: liveGrace,
        pending: !!(pendingMatchAction && pendingMatchAction.room_id === currentRoomId),
        onRoll: function () { submitMatchAction('roll_match', {}); },
        onMove: function (piece, queueIndex) { submitMatchAction('move_match', { p_piece: piece, p_queue_index: queueIndex }); },
        onExpire: function () { expireOnlineTurn(); },
        onRetry: runPendingMatchAction
      };
      if (classicPlayViewDismissed && window.__cf.updateOnline) window.__cf.updateOnline(classicView);
      else if (window.__cf.presentOnline) window.__cf.presentOnline(classicView);
    }
  }
  function discoverActiveRoom(userId, restoreToken) {
    if (!client || !currentUser || currentUser.id !== userId) return Promise.resolve(null);
    return client.from('room_members').select('room_id').eq('user_id', userId).then(function (membershipResult) {
      if (membershipResult.error) throw membershipResult.error;
      if (restoreToken !== roomRestoreSequence || !currentUser || currentUser.id !== userId) return null;
      var roomIds = Array.from(new Set((membershipResult.data || []).map(function (member) { return member.room_id; }).filter(Boolean)));
      if (!roomIds.length) return { rooms: [] };
      return client.from('rooms').select(roomSelectColumns()).in('id', roomIds).then(function (roomResult) {
        if (roomResult.error) throw roomResult.error;
        return { rooms: roomResult.data || [] };
      });
    }).then(function (result) {
      if (!result || restoreToken !== roomRestoreSequence || !currentUser || currentUser.id !== userId) return null;
      function newestRoomWithStatus(status) {
        return result.rooms.filter(function (room) {
          return room.status === status && (room.mode === 'classic' || room.mode === 'ludo_chess');
        }).sort(function (a, b) { return String(b.updated_at || '').localeCompare(String(a.updated_at || '')); })[0];
      }
      var restorableRoom = newestRoomWithStatus('active') || newestRoomWithStatus('waiting');
      if (!restorableRoom) return null;
      currentRoomId = restorableRoom.id;
      roomRestoreRoomId = restorableRoom.id;
      currentRoom = null;
      renderRoomEntryControls();
      sessionStorage.setItem('crossfour.online.room', currentRoomId);
      subscribeRoom();
      // First restore after sign-in is a connect, not a reconnect: using
      // 'reconnecting' here made refreshRoom announce "Room reconnected"
      // over the just-shown sign-in/sign-up status.
      setRoomConnectionState('connecting');
      return refreshRoom();
    }).catch(function (error) {
      if (restoreToken === roomRestoreSequence && currentUser && currentUser.id === userId) {
        setRoomConnectionState(currentRoom ? 'reconnecting' : 'idle', currentRoom ? undefined : 'Could not check for a saved room. Try again when your connection is stable.');
        announce('Saved online room could not be restored: ' + errorText(error), true);
      }
      return null;
    });
  }
  function restoreActiveRoom() {
    if (!client || !currentUser || recoveryMode || guestChessBusy) return Promise.resolve(null);
    renderRoomEntryControls();
    var userId = currentUser.id;
    var roomId = currentRoomId;
    if (roomRestorePromise && roomRestoreUserId === userId && roomRestoreRoomId === roomId) return roomRestorePromise;
    var restoreToken = ++roomRestoreSequence;
    roomRestoreUserId = userId;
    roomRestoreRoomId = roomId;
    if (!roomId) {
      roomRestorePromise = discoverActiveRoom(userId, restoreToken);
    } else {
      subscribeRoom();
      setRoomConnectionState('connecting');
      roomRestorePromise = refreshRoom().then(function (result) {
        if (result && result.unavailable && restoreToken === roomRestoreSequence) return discoverActiveRoom(userId, restoreToken);
        return result;
      });
    }
    var promise = roomRestorePromise;
    return promise.finally(function () {
      if (roomRestorePromise === promise) {
        roomRestorePromise = null;
        roomRestoreUserId = '';
        roomRestoreRoomId = '';
      }
    });
  }
  function missingLockedRulesColumn(error) {
    var message = errorText(error);
    return /locked_rules/i.test(message) &&
      (/PGRST204|42703/i.test(String(error && error.code || '')) || /column|schema cache/i.test(message));
  }
  function readRoomRecord(roomId) {
    var columns = roomSelectColumns();
    return client.from('rooms').select(columns + ',locked_rules').eq('id', roomId).maybeSingle()
      .then(function (result) {
        if (!result.error) {
          return Object.assign({}, result, {
            lockedRulesAvailable: !!(result.data && Object.prototype.hasOwnProperty.call(result.data, 'locked_rules'))
          });
        }
        if (!missingLockedRulesColumn(result.error)) return result;
        return client.from('rooms').select(columns).eq('id', roomId).maybeSingle()
          .then(function (fallback) {
            if (fallback.error) return fallback;
            return Object.assign({}, fallback, { lockedRulesAvailable: false });
          });
      });
  }
  function refreshRoom() {
    if (!client || !currentRoomId || !currentUser) return Promise.resolve(null);
    var requestedRoomId = currentRoomId;
    var userId = currentUser.id;
    var requestSequence = ++roomRefreshSequence;
    // The guest Chess migration may not be applied on this server yet. A
    // missing bot-seat table must degrade to "no computer seat", never to a
    // reconnecting room that pauses ordinary signed-in play.
    var botSeatRead = (anonymousChessEnabled() || isAnonymousUser())
      ? client.from('ludo_chess_bot_seats').select('seat,bot_kind').eq('room_id', requestedRoomId)
        .then(function (result) { return result && !result.error ? result : { data: [], error: null }; },
              function () { return { data: [], error: null }; })
      : Promise.resolve({ data: [], error: null });
    return Promise.all([
      readRoomRecord(requestedRoomId),
      client.from('room_members').select('user_id,seat,role,ready,disconnected_at').eq('room_id', requestedRoomId),
      client.from('room_invites').select('invite_code').eq('room_id', requestedRoomId).limit(1).maybeSingle(),
      client.from('match_states').select('room_id,version,state,updated_at').eq('room_id', requestedRoomId).maybeSingle(),
      client.from('ludo_chess_matches').select('room_id,version,state,draw_offer,updated_at').eq('room_id', requestedRoomId).maybeSingle(),
      botSeatRead
    ]).then(function (results) {
      if (results.some(function (result) { return result.error; })) throw results.filter(function (result) { return result.error; })[0].error;
      if (!results[0].data) {
        var unavailable = new Error('This room ended or your membership is no longer active.');
        unavailable.code = 'ROOM_UNAVAILABLE';
        throw unavailable;
      }
      var roster = (results[1].data || []).slice().sort(function (a, b) {
        return Number(a.seat) - Number(b.seat);
      });
      if (!roster.some(function (member) { return member.user_id === userId; })) {
        var notMember = new Error('Your room membership is no longer active.');
        notMember.code = 'ROOM_UNAVAILABLE';
        throw notMember;
      }
      var ids = roster.map(function (member) { return member.user_id; });
      var profileRead = isAnonymousUser()
        ? Promise.resolve({ data: [], error: null })
        : client.from('profiles').select('id,display_name,handle').in('id', ids);
      return profileRead.then(function (profileResult) {
        if (profileResult.error) throw profileResult.error;
        if (requestSequence !== roomRefreshSequence || currentRoomId !== requestedRoomId || !currentUser || currentUser.id !== userId) return null;
        var profiles = {};
        (profileResult.data || []).forEach(function (profile) { profiles[profile.id] = profile; });
        var existingRoom = currentRoom && currentRoom.id === requestedRoomId ? currentRoom : null;
        var serverMatchState = results[0].data.mode === 'ludo_chess' ? (results[4].data || null) : (results[3].data || null);
        if (existingRoom && existingRoom.matchState && serverMatchState && Number(existingRoom.matchState.version) > Number(serverMatchState.version)) serverMatchState = existingRoom.matchState;
        var roomStatus = results[0].data.status;
        if (existingRoom && (existingRoom.status === 'completed' || existingRoom.status === 'cancelled') && roomStatus === 'active') roomStatus = existingRoom.status;
        var botSeat = results[5] && results[5].data && results[5].data[0] || null;
        var visibleRoster = roster.map(function (member) {
          var profile = profiles[member.user_id] || {};
          return Object.assign({}, member, { displayName: profile.display_name || (member.user_id === userId && isAnonymousUser() ? 'You · Guest' : undefined), handle: profile.handle });
        });
        if (botSeat) visibleRoster.push({ user_id: 'server-computer:' + requestedRoomId, seat: Number(botSeat.seat), role: 'bot', ready: true, displayName: 'Computer', handle: '', isBot: true });
        visibleRoster.sort(function (a, b) { return Number(a.seat) - Number(b.seat); });
        currentRoom = Object.assign({}, results[0].data, {
          lockedRulesAvailable: results[0].lockedRulesAvailable !== false && Object.prototype.hasOwnProperty.call(results[0].data, 'locked_rules'),
          status: roomStatus,
          inviteCode: results[2].data ? results[2].data.invite_code : '',
          matchState: serverMatchState,
          botSeat: botSeat,
          roster: visibleRoster
        });
        var mine = roster.filter(function (member) { return member.user_id === userId; })[0];
        currentRoom.myReady = !!mine.ready;
        if (roomStatus === 'completed' || roomStatus === 'cancelled' || (serverMatchState && serverMatchState.state && serverMatchState.state.phase === 'over')) {
          setRoomConnectionState('ended');
        } else if (roomChannelStatus === 'SUBSCRIBED') {
          var wasReconnecting = roomConnectionState === 'reconnecting';
          setRoomConnectionState('connected');
          if (wasReconnecting) announce('Room reconnected. Latest server state restored.');
        }
        renderRoom();
        flushRoomChatPending();
        return refreshHistory().then(function () { return currentRoom; });
      });
    }).catch(function (error) {
      if (requestSequence !== roomRefreshSequence || currentRoomId !== requestedRoomId || !currentUser || currentUser.id !== userId) return null;
      if (error && error.code === 'ROOM_UNAVAILABLE') {
        clearRoomChannel();
        resetRoomChatState();
        currentRoomId = '';
        currentRoom = null;
        pendingMatchAction = null;
        sessionStorage.removeItem('crossfour.online.pending-match-action');
        sessionStorage.removeItem('crossfour.online.room');
        setRoomConnectionState('idle', 'Room ended or membership ended. Find or join another table.');
        renderRoom();
        announce('The saved room is no longer available. Checking for another active match.');
        return { unavailable: true };
      }
      setRoomConnectionState('reconnecting');
      announce('Room reconnecting. Your saved room and pending action are preserved: ' + errorText(error), true);
      return null;
    });
  }
  function subscribeRoom() {
    if (!client || !currentRoomId || !currentUser) return null;
    if (roomChannel && roomChannel.roomId === currentRoomId && roomChannel.userId === currentUser.id) return roomChannel;
    clearRoomChannel();
    var roomId = currentRoomId;
    var userId = currentUser.id;
    setRoomConnectionState('connecting');
    var channel = client.channel('crossfour-room-' + roomId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: 'id=eq.' + roomId }, refreshRoom)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: 'room_id=eq.' + roomId }, refreshRoom)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_states', filter: 'room_id=eq.' + roomId }, refreshRoom)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ludo_chess_matches', filter: 'room_id=eq.' + roomId }, refreshRoom);
    channel.roomId = roomId;
    channel.userId = userId;
    roomChannel = channel;
    if (anonymousChessEnabled() || isAnonymousUser()) {
      var botChannel = client.channel('crossfour-bot-seat-' + roomId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ludo_chess_bot_seats', filter: 'room_id=eq.' + roomId }, refreshRoom);
      botChannel.roomId = roomId;
      botChannel.userId = userId;
      botSeatChannel = botChannel;
      // Errors are ignored on purpose: takeover/move still refresh through
      // the room_members and ludo_chess_matches subscriptions above.
      botChannel.subscribe(function () {});
    }
    if (onlineQuickChatEnabled() && !isAnonymousUser()) {
      // Quick Chat rides its own channel on purpose: if the chat table or
      // publication is not live yet, its CHANNEL_ERROR must never pause the
      // match through the room channel's reconnecting state.
      var chatChannel = client.channel('crossfour-room-chat-' + roomId)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_chat_messages', filter: 'room_id=eq.' + roomId }, receiveRoomChat);
      chatChannel.roomId = roomId;
      chatChannel.userId = userId;
      roomChatChannel = chatChannel;
      chatChannel.subscribe(function () {});
    }
    roomChannelStatus = 'joining';
    channel.subscribe(function (state) {
      if (roomChannel !== channel || currentRoomId !== roomId || !currentUser || currentUser.id !== userId) return;
      var wasSubscribed = roomChannelStatus === 'SUBSCRIBED';
      roomChannelStatus = state;
      if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
        setRoomConnectionState('reconnecting');
        announce('Live room updates are reconnecting. Match actions are paused until the room is synchronized.', true);
        if (wasSubscribed) noteRoomDisconnect(roomId, userId);
      } else if (state === 'SUBSCRIBED') {
        if (roomDisconnectKey === roomRecoveryToken(roomId, userId)) {
          recoverRoomConnection(roomId, userId).then(function () {
            if (currentRoomId === roomId && currentUser && currentUser.id === userId) return refreshRoom();
          });
        } else refreshRoom();
      }
    });
    return channel;
  }
  function makeActionId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') throw new Error('Secure action IDs are unavailable in this browser.');
    return Array.from(window.crypto.getRandomValues(new Uint8Array(16))).map(function (value) { return value.toString(16).padStart(2, '0'); }).join('');
  }
  function submitMatchAction(rpc, values) {
    if (!currentRoomId || !currentRoom || !currentRoom.matchState || pendingMatchAction) return;
    if (roomConnectionState !== 'connected') return announce('Reconnect to the room before sending a match action.', true);
    try {
      pendingMatchAction = {
        room_id: currentRoomId,
        actor_id: currentUser && currentUser.id,
        rpc: rpc,
        args: Object.assign({ p_room_id: currentRoomId, p_expected_version: currentRoom.matchState.version, p_action_id: makeActionId() }, values)
      };
      sessionStorage.setItem('crossfour.online.pending-match-action', JSON.stringify(pendingMatchAction));
      renderMatch();
      runPendingMatchAction();
    } catch (error) { announce('Online action could not start: ' + errorText(error), true); }
  }
  function runPendingMatchAction() {
    var pending = pendingMatchAction;
    if (!client || !pending || pending.room_id !== currentRoomId) return;
    if (roomConnectionState !== 'connected' || !currentUser || (pending.actor_id && pending.actor_id !== currentUser.id)) return announce('Reconnect to the room before retrying this action.', true);
    announce('Sending the validated match action…');
    callRpc(pending.rpc, pending.args).then(function (result) {
      if (pendingMatchAction !== pending) return;
      pendingMatchAction = null;
      sessionStorage.removeItem('crossfour.online.pending-match-action');
      if (currentRoomId === pending.room_id && currentRoom && (!currentRoom.matchState || Number(result.version) > Number(currentRoom.matchState.version))) {
        currentRoom.matchState = { room_id: pending.room_id, version: result.version, state: result.state, draw_offer: typeof result.draw_offer === 'undefined' ? null : result.draw_offer };
        renderMatch();
      }
      announce(result.duplicate ? 'The server confirmed this was already applied.' : 'Match state updated by the server.');
      return refreshRoom();
    }).catch(function (error) {
      refreshRoom();
      var code = error && error.code;
      if (code && ['40001', '22023', '42501', '55000', 'P0002', '23505'].indexOf(code) >= 0) {
        pendingMatchAction = null;
        sessionStorage.removeItem('crossfour.online.pending-match-action');
      }
      renderMatch();
      announce('Match action was not confirmed: ' + errorText(error) + (pendingMatchAction ? ' Retry uses the same action ID.' : ' Refresh the state and try again.'), true);
    });
  }
  function subscribeWallet() {
    if (!client || !currentUser) return;
    if (walletChannel && walletChannel.userId === currentUser.id) return;
    if (walletChannel) client.removeChannel(walletChannel);
    walletChannel = client.channel('crossfour-wallet-' + currentUser.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'wallets', filter: 'user_id=eq.' + currentUser.id }, refreshAccount)
      .subscribe(function (state) {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') announce('Cloud balance updates are reconnecting.', true);
      });
    walletChannel.userId = currentUser.id;
  }
  function subscribeProfile() {
    if (!client || !currentUser) return;
    if (profileChannel && profileChannel.userId === currentUser.id) return;
    if (profileChannel) client.removeChannel(profileChannel);
    var userId = currentUser.id;
    profileChannel = client.channel('crossfour-profile-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, function (change) {
        if (!currentUser || currentUser.id !== userId) return;
        var row = change && (change.new || change.old) || {};
        if (row.id === userId) refreshAccount();
        if (currentRoom && currentRoom.roster.some(function (member) { return member.user_id === row.id; })) refreshRoom();
      })
      .subscribe(function (state) {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') announce('Live profile updates are reconnecting.', true);
      });
    profileChannel.userId = userId;
  }
  function subscribeHistory() {
    if (!client || !currentUser || isAnonymousUser()) return;
    if (historyChannel && historyChannel.userId === currentUser.id) return;
    if (historyChannel) client.removeChannel(historyChannel);
    var userId = currentUser.id;
    historyChannel = client.channel('crossfour-history-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_history' }, refreshHistory)
      .subscribe(function (state) {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') announce('Live match-history updates are reconnecting.', true);
      });
    historyChannel.userId = userId;
  }
  function attachRoom(result) {
    if (result === staleRoomJoinResult) return null;
    if (!result.room_id) throw new Error('The server did not return a room ID.');
    if (currentRoomId !== result.room_id) {
      roomRestoreSequence++;
      resetRoomChatState();
      roomRestorePromise = null;
      roomRestoreUserId = '';
      roomRestoreRoomId = '';
      selectedChessSquare = -1; selectedChessMoves = []; pendingChessPromotion = null; pendingChessDrawClaim = null;
      classicPlayViewDismissed = false;
      chessMoveHistoryCache = { roomId: '', version: null, rows: [], captures: [] };
      chessReviewCache = { roomId: '', version: null, timeline: null };
      chessReviewIndex = null;
    }
    if (pendingMatchAction && pendingMatchAction.room_id !== result.room_id) {
      pendingMatchAction = null;
      sessionStorage.removeItem('crossfour.online.pending-match-action');
    }
    currentRoomId = result.room_id;
    currentRoom = null;
    renderRoomEntryControls();
    sessionStorage.setItem('crossfour.online.room', currentRoomId);
    setRoomConnectionState('connecting');
    announce(result.championship ? 'Championship match room opened. Both players are pre-seated and ready.'
      : result.bot_seat != null || (isAnonymousUser() && result.status === 'active') ? 'Guest Chess room opened. The server makes computer replies.'
      : result.seat != null && result.bot_seat === null ? 'You took the computer seat. The server preserved the match position.'
      : result.status === 'waiting' ? 'Room ready. Share the code to invite another player.' : 'Joined the waiting room.');
    subscribeRoom();
    return refreshRoom();
  }
  function clearPendingInvite() {
    pendingInvite = '';
    pendingInviteAttemptUserId = '';
    sessionStorage.removeItem('crossfour.online.pending-invite');
    window.history.replaceState({}, '', window.location.pathname + window.location.hash);
  }
  function attemptPendingInvite() {
    if (!pendingInvite || !currentUser || isAnonymousUser() || handlingPendingInvite || pendingInviteAttemptUserId === currentUser.id) return Promise.resolve();
    var userId = currentUser.id;
    var code = pendingInvite;
    pendingInviteAttemptUserId = userId;
    handlingPendingInvite = true;
    return joinInvite(code, true).finally(function () { handlingPendingInvite = false; });
  }
  function joinInvite(code, isPendingAttempt) {
    if (!client || !currentUser || !code || joinRoomInFlight || (handlingPendingInvite && !isPendingAttempt)) return Promise.resolve();
    joinRoomInFlight = true;
    var joinButton = $('online-join-room');
    var codeInput = $('online-join-code');
    joinButton.disabled = true;
    joinButton.setAttribute('aria-busy', 'true');
    joinButton.textContent = 'Joining…';
    codeInput.disabled = true;
    var normalizedCode = code.trim().toUpperCase();
    if (pendingInvite && codeInput) codeInput.value = normalizedCode;
    announce('Joining room…');
    var request;
    try { request = callRpc('join_room', { p_invite_code: normalizedCode }); }
    catch (error) { request = Promise.reject(error); }
    return Promise.resolve(request)
      .then(function (result) {
        if (result && result.error === 'join_rate_limited') throw new Error('Too many join attempts. Please wait a few minutes and try again.');
        if (result && result.error) throw new Error('That invite is invalid, expired, or unavailable. Check the code or ask the host for a fresh invite.');
        var attached = attachRoom(result);
        return Promise.resolve(attached).then(function (room) {
          clearPendingInvite();
          return room;
        });
      })
      .catch(function (error) {
        if (pendingInvite && codeInput) codeInput.value = normalizedCode;
        announce('Could not join room: ' + errorText(error), true);
      })
      .finally(function () {
        joinRoomInFlight = false;
        joinButton.disabled = false;
        joinButton.removeAttribute('aria-busy');
        joinButton.textContent = 'Join';
        codeInput.disabled = false;
      });
  }
  function startOnlineGuestChess() {
    if (!anonymousChessEnabled()) return announce('Online guest Chess is not enabled in this build. The local guest game remains available.', true);
    if (guestChessBusy) return Promise.resolve();
    if (currentUser && !isAnonymousUser()) return announce('Sign out of the account before starting an anonymous guest game.', true);
    guestChessBusy = true;
    announce('Starting a server-backed guest Chess session…');
    return ensureClient().then(function () {
      if (currentUser && isAnonymousUser()) return currentUser;
      return client.auth.getSession().then(function (result) {
        if (result.error) throw result.error;
        var session = result.data && result.data.session;
        if (session && session.user) {
          applyAuthSession('GET_SESSION', session);
          if (isAnonymousUser(session.user)) return session.user;
          throw new Error('Sign out of the account before starting an anonymous guest game.');
        }
        return client.auth.signInAnonymously().then(function (signInResult) {
          if (signInResult.error) throw signInResult.error;
          var nextSession = signInResult.data && signInResult.data.session;
          if (!nextSession || !isAnonymousUser(nextSession.user)) throw new Error('Anonymous sign-in did not return a guest session.');
          currentUser = nextSession.user;
          renderAccount();
          return currentUser;
        });
      });
    }).then(function () {
      var requestId;
      try { requestId = sessionStorage.getItem('crossfour.online.guest-room-request') || ''; } catch (_) { requestId = ''; }
      if (!requestId) {
        requestId = makeActionId();
        try { sessionStorage.setItem('crossfour.online.guest-room-request', requestId); } catch (_) {}
      }
      return callRpc('create_guest_ludo_chess_room', { p_action_id: requestId }).then(function (result) {
        try { sessionStorage.removeItem('crossfour.online.guest-room-request'); } catch (_) {}
        return attachRoom(result);
      });
    }).then(function () {
      announce('Guest Chess is online. The server makes legal computer replies; another player can take the open seat between committed turns. No profile or wallet is used.');
    }).catch(function (error) {
      announce(guestChessUnavailable(error)
        ? 'Online guest Chess is not available on this server yet. The local guest game remains available.'
        : 'Online guest Chess could not start: ' + errorText(error) + '. The local guest game remains available.', true);
    }).finally(function () {
      guestChessBusy = false;
      renderGuestChessControls();
      renderMatch();
    });
  }
  function joinOpenGuestChess() {
    if (!anonymousChessEnabled()) return announce('Online guest Chess is not enabled in this build.', true);
    if (!client || !currentUser || currentRoomId) return announce('Leave the current room before joining an open guest Chess game.', true);
    if (guestChessBusy) return Promise.resolve();
    guestChessBusy = true;
    var attempts = 0;
    function attemptTakeover() {
      attempts++;
      return callRpc('find_ludo_chess_bot_room', {}).then(function (candidate) {
        if (!candidate || !candidate.room_id) throw new Error('No open guest Chess games are available right now.');
        return callRpc('takeover_ludo_chess_bot_room', {
          p_room_id: candidate.room_id,
          p_expected_version: Number(candidate.version),
          p_action_id: makeActionId()
        });
      }).then(function (result) {
        return attachRoom(result).then(function () {
          announce('You took the computer seat at a committed turn boundary. The server preserved the match position.');
        });
      }).catch(function (error) {
        if (attempts < 3 && error && ['40001', '55000', '23505', 'P0002'].indexOf(error.code) >= 0) return attemptTakeover();
        announce(guestChessUnavailable(error)
          ? 'Open guest Chess games are not available on this server yet.'
          : 'Could not join an open guest Chess game: ' + errorText(error), true);
      });
    }
    announce('Finding an open guest Chess game…');
    return attemptTakeover().finally(function () {
      guestChessBusy = false;
      renderGuestChessControls();
    });
  }
  function exitGuestSession() {
    if (!client || !isAnonymousUser()) return Promise.resolve();
    return client.auth.signOut().then(function (result) {
      if (result.error) throw result.error;
      clearAccountChannels();
      clearRoomSelection(true);
      announce('Guest session ended. Sign in with an account, or play the local guest game.');
    }).catch(function (error) { announce('Guest sign-out failed: ' + errorText(error), true); });
  }
  function handleNativeCallback(url) {
    if (!url) return Promise.resolve();
    var parsed;
    try { parsed = new URL(url); } catch (_) { return Promise.resolve(); }
    if (parsed.protocol !== 'com.offerpk.offlineludo:' || parsed.host !== 'auth-callback') return Promise.resolve();
    var code = parsed.searchParams.get('code');
    var isRecovery = parsed.searchParams.get('type') === 'recovery';
    var authError = parsed.searchParams.get('error_description') || parsed.searchParams.get('error');
    if (authError) {
      announce('This email confirmation or password-reset link was rejected or expired.', true);
      return Promise.resolve();
    }
    if (!code) return Promise.resolve();
    return ensureClient().then(function () { return client.auth.exchangeCodeForSession(code); }).then(function (result) {
      if (result.error) throw result.error;
      if (isRecovery) {
        recoveryMode = true;
        renderAccount();
        announce('Choose a new password to finish account recovery.');
      }
    }).catch(function (error) {
      announce('Could not finish email authentication: ' + errorText(error), true);
    });
  }
  function lobbyPreferenceStorage() {
    try { return window.localStorage; } catch (_) { return null; }
  }
  function restoreLobbyPreferences() {
    var preferences = window.OnlineRoomPreferences.load(lobbyPreferenceStorage());
    $('online-mode').value = preferences.mode;
    $('online-capacity').value = preferences.classicCapacity;
    capacityBeforeChess = preferences.classicCapacity;
  }
  function saveLobbyPreferences() {
    window.OnlineRoomPreferences.save(lobbyPreferenceStorage(), $('online-mode').value, capacityBeforeChess);
  }
  function updateRoomModeOptions() {
    var chessMode = $('online-mode').value === 'ludo_chess';
    var capacity = $('online-capacity');
    updateChessAuthControls();
    if (chessMode) {
      if (capacity.value !== '2') capacityBeforeChess = capacity.value;
      capacity.value = '2';
      capacity.disabled = true;
      $('online-mode-note').textContent = 'Ludo Chess uses standard chess rules and exactly two players. Classic Ludo keeps its existing 2–4 player rooms.';
    } else {
      capacity.disabled = false;
      if (capacityBeforeChess && Array.prototype.some.call(capacity.options, function (option) { return option.value === capacityBeforeChess; })) capacity.value = capacityBeforeChess;
      $('online-mode-note').textContent = 'Classic Ludo plays on the same board as offline. House rules lock when the room is created. Mystery and Lucky Chaos remain offline modes.';
    }
    saveLobbyPreferences();
    updateOnlineStakeControls();
  }
  function dismissClassicBoard() {
    if (!currentRoom || currentRoom.mode !== 'classic' || !currentRoom.matchState || !currentRoom.matchState.state) {
      if (window.__cf && window.__cf.hideOnlineBoard) window.__cf.hideOnlineBoard();
      return false;
    }
    classicPlayViewDismissed = true;
    if (window.__cf && window.__cf.hideOnlineBoard) window.__cf.hideOnlineBoard();
    renderRoom();
    announce('Room details are open. Your Classic match is still active.');
    var resume = $('online-classic-resume');
    if (resume && !resume.classList.contains('hidden')) resume.focus({ preventScroll: true });
    return true;
  }
  function resumeClassicBoard() {
    if (!currentRoom || currentRoom.mode !== 'classic' || !currentRoom.matchState || !currentRoom.matchState.state) return;
    classicPlayViewDismissed = false;
    renderMatch();
    announce('Online Classic board restored with the latest server state.');
    $('btn-home').focus({ preventScroll: true });
  }
  var pendingOnlineLeaveConfirmation = null;
  function closeOnlineLeaveConfirmation(prompt, restoreFocus) {
    if (pendingOnlineLeaveConfirmation !== prompt) return;
    pendingOnlineLeaveConfirmation = null;
    document.removeEventListener('keydown', prompt.onKeydown, true);
    prompt.dialog.removeEventListener('click', prompt.onBackdrop);
    prompt.leave.removeEventListener('click', prompt.onLeave);
    prompt.stay.removeEventListener('click', prompt.onStay);
    prompt.leave.onclick = prompt.oldLeaveHandler;
    prompt.stay.onclick = prompt.oldStayHandler;
    prompt.dialog.classList.add('hidden');
    prompt.dialog.classList.toggle('exit-confirm', prompt.hadExitStyle);
    prompt.title.textContent = prompt.titleText;
    prompt.description.textContent = prompt.descriptionText;
    prompt.leave.textContent = prompt.leaveText;
    prompt.leave.className = prompt.leaveClass;
    prompt.stay.textContent = prompt.stayText;
    if (restoreFocus) {
      var target = prompt.returnFocus;
      if (!target || !target.isConnected || (target.closest && target.closest('.hidden'))) target = $('online-quick-match');
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    }
  }
  function confirmOnlineActiveRoomLeave(roomId) {
    if (pendingOnlineLeaveConfirmation) return;
    var dialog = $('confirm'), leave = $('confirm-yes'), stay = $('confirm-no');
    var title = $('confirm-title'), description = $('confirm-text');
    if (!dialog || !leave || !stay || !title || !description || !dialog.classList.contains('hidden')) {
      announce('The leave confirmation could not be opened. Your room was not changed.', true);
      return;
    }
    var prompt = {
      dialog: dialog, leave: leave, stay: stay, title: title, description: description,
      titleText: title.textContent, descriptionText: description.textContent,
      leaveText: leave.textContent, stayText: stay.textContent, leaveClass: leave.className,
      hadExitStyle: dialog.classList.contains('exit-confirm'),
      oldLeaveHandler: leave.onclick, oldStayHandler: stay.onclick, returnFocus: document.activeElement
    };
    prompt.onLeave = function () {
      closeOnlineLeaveConfirmation(prompt, true);
      if (currentRoomId !== roomId) {
        announce('The room changed before confirmation. No room was left.', true);
        return;
      }
      leaveCurrentRoom(roomId);
    };
    prompt.onStay = function () { closeOnlineLeaveConfirmation(prompt, true); };
    prompt.onBackdrop = function (event) {
      if (event.target === dialog) closeOnlineLeaveConfirmation(prompt, true);
    };
    prompt.onKeydown = function (event) {
      if (pendingOnlineLeaveConfirmation !== prompt) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeOnlineLeaveConfirmation(prompt, true);
      } else if (event.key === 'Tab') {
        var active = document.activeElement;
        if (event.shiftKey && active === stay) { event.preventDefault(); leave.focus(); }
        else if (!event.shiftKey && active === leave) { event.preventDefault(); stay.focus(); }
        else if (active !== leave && active !== stay) { event.preventDefault(); (event.shiftKey ? leave : stay).focus(); }
      }
    };
    pendingOnlineLeaveConfirmation = prompt;
    leave.onclick = null;
    stay.onclick = null;
    title.textContent = 'Leave active match?';
    description.textContent = 'Leaving now ends this match for everyone and marks it abandoned. You will not be able to resume it.';
    leave.textContent = 'Leave match';
    leave.className = 'btn plate danger';
    stay.textContent = 'Stay in room';
    dialog.classList.add('exit-confirm');
    dialog.classList.remove('hidden');
    leave.addEventListener('click', prompt.onLeave);
    stay.addEventListener('click', prompt.onStay);
    dialog.addEventListener('click', prompt.onBackdrop);
    document.addEventListener('keydown', prompt.onKeydown, true);
    stay.focus({ preventScroll: true });
  }
  function leaveCurrentRoom(roomId) {
    if (!roomId || roomId !== currentRoomId) return Promise.resolve(false);
    var wasAnonymous = isAnonymousUser();
    announce(wasAnonymous ? 'Ending the guest game…' : 'Leaving the room…');
    return callRpc('leave_room', { p_room_id: roomId })
      .then(function () {
        if (currentRoomId !== roomId) return false;
        clearRoomSelection(true);
        if (wasAnonymous) return exitGuestSession().then(function () { return true; });
        announce('You left the room.');
        if (!screen.classList.contains('hidden')) $('online-quick-match').focus({ preventScroll: true });
        return refreshHistory().then(function () { return true; });
      })
      .catch(function (error) {
        if (currentRoomId === roomId) {
          announce((wasAnonymous ? 'Guest exit failed: ' : 'Could not leave room: ') + errorText(error), true);
          $('online-leave-room').focus({ preventScroll: true });
        }
        return false;
      });
  }
  function requestLeaveRoom() {
    var roomId = currentRoomId;
    if (!roomId) {
      if (isAnonymousUser()) exitGuestSession();
      return;
    }
    if (currentRoom && currentRoom.id === roomId && currentRoom.status === 'active') {
      confirmOnlineActiveRoomLeave(roomId);
      return;
    }
    leaveCurrentRoom(roomId);
  }
  function bindEvents() {
    $('btn-online').addEventListener('click', openOnline);
    $('btn-home').addEventListener('click', function () {
      if (window.__cf && window.__cf.game && window.__cf.game.online) dismissClassicBoard();
    }, true);
    $('online-back').addEventListener('click', closeOnline);
    $('online-history-load-more').addEventListener('click', loadMoreHistory);
    $('online-history-retry').addEventListener('click', function () { refreshHistory(true); });
    $('online-auth-form').addEventListener('submit', function (event) {
      event.preventDefault();
      signInWithPassword();
    });
    $('online-signup').addEventListener('click', signUpWithPassword);
    $('online-play-online-guest').addEventListener('click', startOnlineGuestChess);
    $('online-guest-create-room').addEventListener('click', startOnlineGuestChess);
    $('online-join-guest-chess').addEventListener('click', joinOpenGuestChess);
    $('online-guest-exit').addEventListener('click', exitGuestSession);
    $('online-reset-request').addEventListener('click', requestPasswordReset);
    $('online-recovery-form').addEventListener('submit', updateRecoveredPassword);
    restoreLobbyPreferences();
    $('online-mode').addEventListener('change', updateRoomModeOptions);
    $('online-entry-fee').addEventListener('change', updateOnlineStakeControls);
    $('online-capacity').addEventListener('change', function () {
      if ($('online-mode').value !== 'ludo_chess') capacityBeforeChess = $('online-capacity').value;
      saveLobbyPreferences();
    });
    $('online-championship-enter').addEventListener('click', function () {
      if (!client || !currentUser || !onlineChampionshipsEnabled || onlineChampionshipBusy) return;
      var fee = Number($('online-championship-fee').value);
      onlineChampionshipBusy = true; updateOnlineStakeControls();
      callRpc('enter_online_championship', { p_entry_fee: fee }).then(function (result) {
        renderOnlineChampionship(result);
        announce(result.status === 'waiting' ? 'Championship entry recorded. Your coins are held until the bracket fills; you can leave now for a refund.' : result.status === 'active' ? 'Championship status refreshed. Open your assigned match when ready.' : 'Championship status refreshed.');
        refreshAccount();
      }).catch(function (error) {
        announce('Championship entry could not be completed: ' + errorText(error), true);
      }).finally(function () { onlineChampionshipBusy = false; updateOnlineStakeControls(); });
    });
    $('online-championship-leave').addEventListener('click', function () {
      if (!client || !currentUser || !onlineChampionshipsEnabled || onlineChampionshipBusy) return;
      onlineChampionshipBusy = true; updateOnlineStakeControls();
      callRpc('leave_online_championship', {}).then(function (result) {
        announce('Waiting entry cancelled. ' + Number(result.entry_fee || 0).toLocaleString('en-US') + ' cloud coins were refunded.');
        refreshAccount();
      }).catch(function (error) {
        announce('Championship entry could not be cancelled: ' + errorText(error), true);
      }).finally(function () { onlineChampionshipBusy = false; updateOnlineStakeControls(); });
    });
    $('online-championship-open').addEventListener('click', function () {
      if (!onlineChampionship || !onlineChampionship.room_id) return;
      attachRoom({ room_id: onlineChampionship.room_id, status: 'waiting', championship: true })
        .catch(function (error) { announce('Championship match could not be opened: ' + errorText(error), true); });
    });
    updateRoomModeOptions();
    $('online-signout').addEventListener('click', function () {
      if (!client) return;
      client.auth.signOut().then(function (result) {
        if (result.error) throw result.error;
        clearAccountChannels();
        clearRoomSelection(true);
      }).catch(function (error) { announce('Sign-out failed: ' + errorText(error), true); });
    });
    $('online-profile-name').addEventListener('input', function () {
      if (!currentUser || isAnonymousUser()) return;
      profileNameDraftUserId = currentUser.id;
      profileNameDraftValue = this.value;
    });
    $('online-profile-form').addEventListener('submit', function (event) {
      event.preventDefault();
      if (!client || !currentUser) return;
      var requestedUserId = currentUser.id;
      var profileNameField = $('online-profile-name');
      var submittedValue = profileNameField.value;
      var displayName = submittedValue.trim();
      if (!displayName || displayName.length > 32) return announce('Choose a display name from 1 to 32 characters.', true);
      client.from('profiles').update({ display_name: displayName }).eq('id', requestedUserId)
        .then(function (result) {
          if (result.error) throw result.error;
          if (currentUser && currentUser.id === requestedUserId && profileNameDraftUserId === requestedUserId &&
            profileNameDraftValue === submittedValue && profileNameField.value === submittedValue) {
            if (window.OnlineProfileNameFeedback) window.OnlineProfileNameFeedback.setValue(displayName);
            else profileNameField.value = displayName;
            profileNameDraftUserId = '';
            profileNameDraftValue = '';
          }
          if (!currentUser || currentUser.id !== requestedUserId) return;
          announce('Display name saved to your online profile.');
          return refreshAccount().then(function () { return refreshRoom(); });
        }).catch(function (error) { announce('Profile update failed: ' + errorText(error), true); });
    });
    function classicRulesPayload() {
      var rules = window.__cf && window.__cf.save && window.__cf.save.rules;
      if (!rules) return { rollStyle: 'star', safeSquares: true, captureToEnter: false, blocks: false, bonusOnCapture: true, bonusOnHome: true, arrows: false, noCapture: false };
      return {
        rollStyle: rules.rollStyle === 'classic' ? 'classic' : 'star',
        safeSquares: !!rules.safeSquares, captureToEnter: !!rules.captureToEnter, blocks: !!rules.blocks,
        bonusOnCapture: !!rules.bonusOnCapture, bonusOnHome: !!rules.bonusOnHome, arrows: !!rules.arrows, noCapture: !!rules.noCapture
      };
    }
    function roomRpcArgs() {
      var args = { p_mode: $('online-mode').value, p_capacity: Number($('online-capacity').value) };
      if (onlineStakesEnabled) args.p_entry_fee = selectedOnlineEntryFee();
      if (args.p_mode === 'classic') args.p_rules = classicRulesPayload();
      return args;
    }
    function missingRulesRpc(error) {
      var text = errorText(error);
      return /create_room|quick_match|schema cache|Could not find the function|PGRST202/i.test(text);
    }
    function classicRulesForFinishedMatch(state) {
      var rules = state && state.rules;
      if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return classicRulesPayload();
      return {
        rollStyle: rules.rollStyle === 'classic' ? 'classic' : 'star',
        safeSquares: typeof rules.safeSquares === 'boolean' ? rules.safeSquares : true,
        captureToEnter: !!rules.captureToEnter,
        blocks: !!rules.blocks,
        bonusOnCapture: typeof rules.bonusOnCapture === 'boolean' ? rules.bonusOnCapture : true,
        bonusOnHome: typeof rules.bonusOnHome === 'boolean' ? rules.bonusOnHome : true,
        arrows: !!rules.arrows,
        noCapture: !!rules.noCapture
      };
    }
    function createClassicNextRoom() {
      var sourceRoom = currentRoom;
      var match = sourceRoom && sourceRoom.matchState;
      var state = match && match.state;
      if (!client || !currentUser || !sourceRoom || sourceRoom.mode !== 'classic' || !state || state.phase !== 'over' || creatingClassicNextRoom) return;
      var capacity = Number(sourceRoom.capacity);
      if ([2, 3, 4].indexOf(capacity) < 0) return announce('Could not reuse this Classic table’s seat count. Choose a new room from the lobby.', true);
      var args = { p_mode: 'classic', p_capacity: capacity, p_rules: classicRulesForFinishedMatch(state) };
      creatingClassicNextRoom = true;
      renderMatch();
      announce('Creating a new Classic invite room with the completed match settings…');
      var request;
      try { request = callRpc('create_room', args); }
      catch (error) { request = Promise.reject(error); }
      return Promise.resolve(request).catch(function (error) {
        if (!args.p_rules || !missingRulesRpc(error)) throw error;
        announce('This server has not applied the Classic rules update; creating the new room with server defaults.', true);
        return callRpc('create_room', { p_mode: 'classic', p_capacity: capacity });
      }).then(function (result) {
        return attachRoom(result).then(function () {
          if (currentRoom && currentRoom.id === result.room_id) {
            announce('New Classic invite room is ready. Share its code to invite players; the completed result remains in match history.');
          } else {
            announce('New Classic invite room was created. Reconnecting to load its invite code.', true);
          }
        });
      }).catch(function (error) {
        announce('New Classic room could not be created: ' + errorText(error), true);
      }).finally(function () {
        creatingClassicNextRoom = false;
        renderMatch();
      });
    }
    function runCreateRoomRequest(request) {
      if (!client || createRoomInFlight) return;
      createRoomInFlight = true;
      $('online-create-room').disabled = true;
      $('online-create-room').setAttribute('aria-busy', 'true');
      $('online-quick-match').disabled = true;
      var promise;
      try { promise = request(); } catch (error) { promise = Promise.reject(error); }
      return Promise.resolve(promise).finally(function () {
        createRoomInFlight = false;
        $('online-create-room').disabled = false;
        $('online-create-room').removeAttribute('aria-busy');
        $('online-quick-match').disabled = false;
      });
    }
    $('online-create-room').addEventListener('click', function () {
      if (!client) return;
      var args = roomRpcArgs();
      var useStakeRpc = onlineStakesEnabled;
      runCreateRoomRequest(function () { return callRpc(useStakeRpc ? 'create_wager_room' : 'create_room', args).then(attachRoom).catch(function (error) {
        if (!useStakeRpc && args.p_rules && missingRulesRpc(error)) {
          announce('This server has not applied the v1.4.0 rules migration, so house rules cannot be locked yet. Creating the room with the previous server rules.', true);
          return callRpc('create_room', { p_mode: args.p_mode, p_capacity: args.p_capacity }).then(attachRoom);
        }
        announce('Room could not be created: ' + errorText(error), true);
      }); });
    });
    $('online-quick-match').addEventListener('click', function () {
      if (!client || createRoomInFlight) return;
      var args = roomRpcArgs();
      var useStakeRpc = onlineStakesEnabled;
      callRpc(useStakeRpc ? 'quick_match_wager' : 'quick_match', args).then(attachRoom).catch(function (error) {
        if (!useStakeRpc && args.p_rules && missingRulesRpc(error)) {
          announce('This server has not applied the v1.4.0 rules migration, so quick match cannot lock house rules yet. Searching with the previous server rules.', true);
          return callRpc('quick_match', { p_mode: args.p_mode, p_capacity: args.p_capacity }).then(attachRoom);
        }
        announce('Matchmaking failed: ' + errorText(error), true);
      });
    });
    $('online-join-room').addEventListener('click', function () { joinInvite($('online-join-code').value); });
    $('online-join-code').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); joinInvite($('online-join-code').value); }
    });
    $('online-share-invite').addEventListener('click', shareInvite);
    $('online-copy-invite').addEventListener('click', copyInviteLink);
    $('online-ready').addEventListener('click', function () {
      var roomId = currentRoomId;
      if (!roomId || !currentRoom || readyRequestRoomId) return;
      readyRequestRoomId = roomId;
      var button = $('online-ready');
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      callRpc('set_room_ready', { p_room_id: roomId, p_ready: !currentRoom.myReady })
        .then(function () { if (currentRoomId === roomId) return refreshRoom(); })
        .catch(function (error) {
          if (currentRoomId === roomId) announce('Ready status could not be changed: ' + errorText(error), true);
        })
        .finally(function () {
          if (readyRequestRoomId !== roomId) return;
          readyRequestRoomId = '';
          button.disabled = false;
          button.removeAttribute('aria-busy');
        });
    });
    $('online-start-room').addEventListener('click', function () {
      var roomId = currentRoomId;
      if (!roomId || !currentRoom || startRoomRequestRoomId) return;
      var mode = currentRoom.mode;
      startRoomRequestRoomId = roomId;
      var button = $('online-start-room');
      button.textContent = 'Starting…';
      button.setAttribute('aria-busy', 'true');
      var request;
      try { request = callRpc('start_room', { p_room_id: roomId }); }
      catch (error) { request = Promise.reject(error); }
      Promise.resolve(request)
        .then(function () {
          if (currentRoomId !== roomId) return;
          announce(mode === 'ludo_chess' ? 'Ludo Chess table started. The server owns legal-move validation and match state.' : 'Online Classic table started. The server owns dice, turn validation and match state.');
          return refreshRoom();
        })
        .catch(function (error) {
          if (currentRoomId === roomId) announce('Table could not be started: ' + errorText(error), true);
        })
        .finally(function () {
          if (startRoomRequestRoomId !== roomId) return;
          startRoomRequestRoomId = '';
          if (currentRoomId === roomId) button.textContent = currentRoom && currentRoom.championship_match ? 'Start Championship match' : 'Start table';
          button.removeAttribute('aria-busy');
        });
    });
    $('online-classic-next-room').addEventListener('click', createClassicNextRoom);
    $('online-roll').addEventListener('click', function () { submitMatchAction('roll_match', {}); });
    $('online-classic-result-share-button').addEventListener('click', shareClassicResult);
    $('online-match-retry').addEventListener('click', runPendingMatchAction);
    if ($('online-board-retry')) $('online-board-retry').addEventListener('click', runPendingMatchAction);
    $('online-chess-promotion').querySelectorAll('[data-promotion]').forEach(function (button) {
      button.addEventListener('click', function () {
        if (!pendingChessPromotion || pendingMatchAction) return;
        var move = pendingChessPromotion; pendingChessPromotion = null;
        if (stageDrawClaimByMove({ from: move.from, to: move.to, promotion: button.dataset.promotion }, currentRoom && currentRoom.matchState && currentRoom.matchState.state, true)) return;
        selectedChessSquare = -1; selectedChessMoves = [];
        submitMatchAction('ludo_chess_move', { p_from: move.from, p_to: move.to, p_promotion: button.dataset.promotion });
      });
    });
    $('online-chess-claim-draw').addEventListener('click', function () {
      var claim = pendingChessDrawClaim;
      if (!claim) return submitMatchAction('claim_ludo_chess_draw', {});
      if (!currentRoom || !currentRoom.matchState || claim.roomId !== currentRoomId || claim.version !== Number(currentRoom.matchState.version)) {
        pendingChessDrawClaim = null;
        renderMatch();
        return announce('The position changed before the draw claim. Review the latest board and try again.', true);
      }
      pendingChessDrawClaim = null;
      selectedChessSquare = -1; selectedChessMoves = [];
      submitMatchAction('claim_ludo_chess_draw_by_move', { p_from: claim.from, p_to: claim.to, p_promotion: claim.promotion });
    });
    $('online-chess-play-claimable-move').addEventListener('click', function () {
      var move = pendingChessDrawClaim;
      if (!move || !currentRoom || !currentRoom.matchState || move.roomId !== currentRoomId || move.version !== Number(currentRoom.matchState.version)) {
        pendingChessDrawClaim = null;
        renderMatch();
        return announce('The position changed before the move. Review the latest board and try again.', true);
      }
      pendingChessDrawClaim = null;
      selectedChessSquare = -1; selectedChessMoves = [];
      submitMatchAction('ludo_chess_move', { p_from: move.from, p_to: move.to, p_promotion: move.promotion });
    });
    $('online-chess-offer-draw').addEventListener('click', function () { submitMatchAction('offer_ludo_chess_draw', {}); });
    $('online-chess-accept-draw').addEventListener('click', function () { submitMatchAction('respond_ludo_chess_draw', { p_response: 'accept' }); });
    $('online-chess-decline-draw').addEventListener('click', function () { submitMatchAction('respond_ludo_chess_draw', { p_response: 'decline' }); });
    $('online-chess-withdraw-draw').addEventListener('click', function () { submitMatchAction('respond_ludo_chess_draw', { p_response: 'withdraw' }); });
    $('online-chess-resign').addEventListener('click', function () { submitMatchAction('resign_ludo_chess', {}); });
    $('online-chess-copy-pgn').addEventListener('click', copyChessPgn);
    $('online-chess-download-pgn').addEventListener('click', downloadCurrentChessPgn);
    $('online-chess-review-start').addEventListener('click', function () { navigateChessReview('start'); });
    $('online-chess-review-previous').addEventListener('click', function () { navigateChessReview('previous'); });
    $('online-chess-review-next').addEventListener('click', function () { navigateChessReview('next'); });
    $('online-chess-review-live').addEventListener('click', function () { navigateChessReview('live'); });
    $('online-chess-back').addEventListener('click', function () {
      chessPlayViewDismissed = true;
      renderMatch();
      $('online-chess-resume').focus({ preventScroll: true });
    });
    $('online-chess-resume').addEventListener('click', function () {
      chessPlayViewDismissed = false;
      renderMatch();
      $('online-chess-screen-title').focus({ preventScroll: true });
    });
    $('online-classic-resume').addEventListener('click', resumeClassicBoard);
    $('online-leave-room').addEventListener('click', requestLeaveRoom);
    function refreshAfterReconnect() {
      // The lobby screen hides behind the active Classic board; reconnect
      // refresh must still run while that board is the visible screen.
      if (!currentUser || !client || (screen.classList.contains('hidden') && $('game').classList.contains('hidden'))) return;
      if (!currentRoomId) { restoreActiveRoom(); return; }
      var roomId = currentRoomId;
      var userId = currentUser.id;
      if (roomChannel && ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].indexOf(roomChannelStatus) >= 0) clearRoomChannel();
      subscribeRoom();
      var rejoin = currentRoom && currentRoom.mode === 'classic' && currentRoom.status === 'active'
        ? recoverRoomConnection(roomId, userId)
        : Promise.resolve(null);
      rejoin.then(function () {
        if (currentRoomId === roomId && currentUser && currentUser.id === userId) return refreshRoom();
      });
    }
    window.addEventListener('online', refreshAfterReconnect);
    window.addEventListener('offline', function () {
      if (currentRoomId && currentUser) {
        setRoomConnectionState('reconnecting');
        announce('Connection lost. You have a short reconnect window to rejoin the same seat. No computer takes your place.', true);
        if (currentRoom && currentRoom.mode === 'classic' && currentRoom.status === 'active') {
          noteRoomDisconnect(currentRoomId, currentUser.id);
        }
      }
    });
    window.addEventListener('focus', refreshAfterReconnect);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshAfterReconnect();
    });
  }
  function configureNativeCallback() {
    if (!isNative() || nativeCallbackConfigured) return;
    var app = plugin('App');
    if (app && typeof app.addListener === 'function') {
      nativeCallbackConfigured = true;
      app.addListener('appUrlOpen', function (event) { handleNativeCallback(event && event.url); });
      if (typeof app.getLaunchUrl === 'function') {
        app.getLaunchUrl().then(function (event) { if (event && event.url) handleNativeCallback(event.url); })
          .catch(function (error) { announce('Could not read the sign-in return link: ' + errorText(error), true); });
      }
    }
  }
  function startUserSession() {
    if (!currentUser || recoveryMode) return;
    var userId = currentUser.id;
    if (!isAnonymousUser()) {
      refreshAccount();
      subscribeWallet();
      subscribeProfile();
    }
    subscribeHistory();
    if (pendingInvite && !isAnonymousUser()) attemptPendingInvite();
    else if (isAnonymousUser()) restoreActiveRoom();
    else cleanupStaleWaitingRooms().then(function () {
      if (currentUser && currentUser.id === userId && !recoveryMode) restoreActiveRoom();
    });
    return userId;
  }
  function applyAuthSession(event, session) {
    var nextUser = session && session.user ? session.user : null;
    var oldUserId = currentUser && currentUser.id;
    var nextUserId = nextUser && nextUser.id;
    var identityChanged = oldUserId !== nextUserId;
    if (identityChanged) {
      authSessionGeneration++;
      profileNameDraftUserId = '';
      profileNameDraftValue = '';
      if (window.OnlineProfileNameFeedback) window.OnlineProfileNameFeedback.setValue('');
      else $('online-profile-name').value = '';
    }
    if (event === 'PASSWORD_RECOVERY') recoveryMode = true;
    else if (event === 'SIGNED_OUT') recoveryMode = false;
    if (oldUserId && oldUserId !== nextUserId) {
      clearAccountChannels();
      clearRoomSelection(true);
    }
    if (identityChanged) {
      onlineStakesEnabled = false;
      onlineChampionshipsEnabled = false;
      onlineChampionship = null;
      onlineChampionshipSequence++;
    }
    if (!nextUser) {
      recoveryMode = false;
      clearAccountChannels();
      clearRoomSelection(true);
    }
    currentUser = nextUser;
    renderAccount();
    if (currentUser && !recoveryMode && (identityChanged || event === 'GET_SESSION' || event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
      var userId = currentUser.id;
      window.setTimeout(function () {
        if (currentUser && currentUser.id === userId && !recoveryMode) startUserSession();
      }, 0);
    }
  }
  function initializeClient() {
    if (client) return Promise.resolve(client);
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      return Promise.reject(new Error('The Supabase sign-in client did not load.'));
    }
    client = window.supabase.createClient(config.url, config.publishableKey, {
      auth: { flowType: 'pkce', autoRefreshToken: true, persistSession: true, detectSessionInUrl: !isNative() }
    });
    var originalRpc = client.rpc.bind(client);
    client.rpc = function (name, args) {
      if (name !== 'join_room') return originalRpc(name, args);
      var requestUserId = currentUser && currentUser.id;
      var requestGeneration = authSessionGeneration;
      var request;
      try { request = originalRpc(name, args); } catch (error) { return Promise.reject(error); }
      function isStale() {
        return !currentUser || currentUser.id !== requestUserId || authSessionGeneration !== requestGeneration;
      }
      return Promise.resolve(request).then(function (result) {
        return isStale() ? { data: staleRoomJoinResult, error: null } : result;
      }, function (error) {
        if (isStale()) return { data: staleRoomJoinResult, error: null };
        throw error;
      });
    };
    renderAccount();
    client.auth.onAuthStateChange(applyAuthSession);
    client.auth.getSession().then(function (result) {
      if (result.error) throw result.error;
      applyAuthSession('GET_SESSION', result.data.session);
    }).catch(function (error) { announce('Could not check your online session: ' + errorText(error), true); });
    return Promise.resolve(client);
  }
  function ensureClient() {
    if (client) return Promise.resolve(client);
    if (!isConfigured()) return Promise.reject(new Error('No Supabase project is configured.'));
    if (sdkLoading) return sdkLoading;
    sdkLoading = new Promise(function (resolve, reject) {
      if (window.supabase && typeof window.supabase.createClient === 'function') {
        initializeClient().then(resolve, reject);
        return;
      }
      var script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/dist/umd/supabase.min.js';
      script.integrity = 'sha384-WgXwGL6fUsYJWNaKJgVbrJKGRQwc1vieh2oy4kw9nXqpNDz3tdSsqEYUgeHD/NuF';
      script.crossOrigin = 'anonymous';
      script.async = true;
      script.onload = function () { initializeClient().then(resolve, reject); };
      script.onerror = function () { script.remove(); reject(new Error('The online sign-in client could not be downloaded.')); };
      document.head.appendChild(script);
    }).catch(function (error) {
      sdkLoading = null;
      throw error;
    });
    return sdkLoading;
  }
  function initialize() {
    bindEvents();
    initializeChessNewRoomActions();
    renderAccount();
    configureNativeCallback();
    if (!isConfigured()) {
      $('online-config-note').textContent = 'Online rooms and cloud balances are inactive until the approved Supabase project is configured.';
    } else {
      announce('Online Ludo backend is configured. Open Online rooms to sign in with email and password.');
    }
  }

  if (!home || !screen || !statusLine) return;
  initialize();
  window.__crossfourOnline = {
    isConfigured: isConfigured,
    open: openOnline,
    close: closeOnline,
    dismissClassicBoard: dismissClassicBoard
  };
})();
