document.addEventListener("DOMContentLoaded", () => {
  const socket = io();
  
  // ========== DOM ELEMENTS ==========
  const loginScreen = document.getElementById("loginScreen");
  const appContainer = document.getElementById("appContainer");
  const joinBtn = document.getElementById("joinBtn");
  const usernameInput = document.getElementById("usernameInput");
  const currentUserName = document.getElementById("currentUserName");
  const onlineUsersList = document.getElementById("onlineUsersList");
  const onlineCount = document.getElementById("onlineCount");
  const groupList = document.getElementById("groupList");
  const addGroupBtn = document.getElementById("addGroupBtn");
  const searchInput = document.getElementById("searchInput");
  const chatTitle = document.getElementById("chatTitle");
  const chatSubtitle = document.getElementById("chatSubtitle");
  const chatMessages = document.getElementById("chatMessages");
  const messageInput = document.getElementById("messageInput");
  const sendBtn = document.getElementById("sendBtn");
  const systemMessage = document.getElementById("systemMessage");
  const systemMessageText = document.getElementById("systemMessageText");
  const toggleFullscreenBtn = document.getElementById("toggleFullscreenBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const groupInfoBtn = document.getElementById("groupInfoBtn");
  const groupDetailsModal = document.getElementById("groupDetailsModal");
  const privateChatModal = document.getElementById("privateChatModal");
  const closeGroupDetails = document.getElementById("closeGroupDetails");
  const closePrivateChat = document.getElementById("closePrivateChat");
  const modalGroupName = document.getElementById("modalGroupName");
  const modalGroupCreator = document.getElementById("modalGroupCreator");
  const modalGroupDate = document.getElementById("modalGroupDate");
  const modalGroupMembers = document.getElementById("modalGroupMembers");
  const groupMediaList = document.getElementById("groupMediaList");
  const exitGroupBtn = document.getElementById("exitGroupBtn");
  const privateChatUserName = document.getElementById("privateChatUserName");
  const privateChatMessages = document.getElementById("privateChatMessages");
  const privateMessageInput = document.getElementById("privateMessageInput");
  const sendPrivateBtn = document.getElementById("sendPrivateBtn");
  
  // ========== STATE VARIABLES ==========
  let userName = "";
  let activeGroup = null;
  let privateChatUser = null;
  let users = [];
  let groups = [];
  let groupDetailsData = {};
  let mediaItems = {};
  let privateMessages = {};
  let unreadPrivateMessages = new Set();
  let displayedMessageIds = new Set(); // Track displayed message IDs to prevent duplicates
  let pendingGroupMessages = new Map(); // Track messages we've sent optimistically
  
  // ========== UTILITY FUNCTIONS ==========
  function getColorFromName(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = ['A7C7E7', 'FFDAB9', '98FF98', '23A9F2', '1E88E5', '4CAF50', 'FF9800', '9C27B0'];
    return colors[Math.abs(hash) % colors.length];
  }
  
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
  
  function formatTime(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  
  function showSystemMessage(message) {
    systemMessageText.textContent = message;
    systemMessage.classList.remove("hidden");
    
    setTimeout(() => {
      systemMessage.classList.add("hidden");
    }, 5000);
  }
  
  function showNotification(title, message) {
    // Check if browser notifications are supported and allowed
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body: message, icon: '/favicon.ico' });
    }
    
    // Also show visual notification in app
    const notification = document.createElement("div");
    notification.className = "notification-toast";
    notification.innerHTML = `
      <strong>${title}</strong>
      <p>${message}</p>
    `;
    document.body.appendChild(notification);
    
    setTimeout(() => {
      notification.classList.add("fade-out");
      setTimeout(() => notification.remove(), 300);
    }, 3000);
  }
  
  // Request notification permission on load
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
  
  // ========== STEP 1: USER AUTHENTICATION ==========
  joinBtn.addEventListener("click", handleLogin);
  
  usernameInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") handleLogin();
  });
  
  function handleLogin() {
    const name = usernameInput.value.trim();
    if (!name) {
      alert("Please enter your name");
      return;
    }
    
    userName = name;
    currentUserName.textContent = userName;
    
    socket.emit("userLogin", { userName });
    
    loginScreen.classList.add("hidden");
    appContainer.classList.remove("hidden");
    
    showSystemMessage(`Welcome ${userName}! You are now online.`);
  }
  
  // ========== STEP 2: REAL-TIME ONLINE USERS ==========
  socket.on("onlineUsers", (onlineUsers) => {
    users = onlineUsers.filter(user => user.name !== userName);
    updateOnlineUsersList();
    onlineCount.textContent = users.length;
  });
  
  function updateOnlineUsersList() {
    onlineUsersList.innerHTML = "";
    
    users.forEach(user => {
      const hasUnread = unreadPrivateMessages.has(user.name);
      const li = document.createElement("li");
      
      li.innerHTML = `
        <div class="user-avatar-small" style="background: #${getColorFromName(user.name)}">
          <i class="fas fa-user"></i>
          ${hasUnread ? '<span class="notification-badge">!</span>' : ''}
        </div>
        <div class="user-info-small">
          <h5>${user.name}</h5>
          <p><span class="status-dot online"></span> Online</p>
        </div>
        <button class="private-chat-btn" data-user="${user.name}" title="Start private chat">
          <i class="fas fa-comment-alt"></i>
        </button>
      `;
      
      onlineUsersList.appendChild(li);
    });
    
    // Add event listeners for private chat buttons
    document.querySelectorAll(".private-chat-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        const targetUser = e.currentTarget.getAttribute("data-user");
        startPrivateChat(targetUser);
      });
    });
  }
  
  // ========== PRIVATE CHAT FUNCTIONALITY ==========
  function startPrivateChat(targetUser) {
    privateChatUser = targetUser;
    privateChatUserName.textContent = targetUser;
    privateChatModal.classList.remove("hidden");
    privateMessageInput.focus();
    
    // Clear unread notification for this user
    unreadPrivateMessages.delete(targetUser);
    updateOnlineUsersList();
    
    // Clear and load messages
    privateChatMessages.innerHTML = "";
    
    const chatKey = [userName, targetUser].sort().join("_");
    if (privateMessages[chatKey]) {
      privateMessages[chatKey].forEach(msg => {
        addPrivateMessageToChat(msg, false);
      });
    }
  }
  
  closePrivateChat.addEventListener("click", () => {
    privateChatModal.classList.add("hidden");
    privateChatUser = null;
  });
  
  sendPrivateBtn.addEventListener("click", sendPrivateMessage);
  privateMessageInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") sendPrivateMessage();
  });
  
  function sendPrivateMessage() {
    const msg = privateMessageInput.value.trim();
    if (!msg || !privateChatUser) return;
    
    const messageId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const timestamp = new Date().toISOString();
    const messageData = {
      from: userName,
      to: privateChatUser,
      message: msg,
      timestamp: timestamp,
      messageId: messageId
    };
    
    // Store message locally first
    const chatKey = [userName, privateChatUser].sort().join("_");
    if (!privateMessages[chatKey]) {
      privateMessages[chatKey] = [];
    }
    
    // Add to local storage with type 'sent'
    privateMessages[chatKey].push({
      ...messageData,
      type: "sent"
    });
    
    // Mark as displayed
    displayedMessageIds.add(messageId);
    
    // Display message immediately (optimistic update)
    addPrivateMessageToChat({
      ...messageData,
      type: "sent"
    }, true);
    
    // Send to server
    socket.emit("privateMessage", messageData);
    
    privateMessageInput.value = "";
    privateChatMessages.scrollTop = privateChatMessages.scrollHeight;
  }
  
  socket.on("privateMessage", (data) => {
    const { from, to, message, timestamp, messageId } = data;
    
    // Skip if we've already displayed this message
    if (displayedMessageIds.has(messageId)) {
      return;
    }
    
    const chatKey = [from, to].sort().join("_");
    if (!privateMessages[chatKey]) {
      privateMessages[chatKey] = [];
    }
    
    // Mark as displayed
    displayedMessageIds.add(messageId);
    
    // Determine message type
    const type = from === userName ? "sent" : "received";
    
    // Store the message
    privateMessages[chatKey].push({
      from,
      message,
      timestamp,
      messageId,
      type: type
    });
    
    // If private chat is open with this user, show the message
    if (privateChatUser && (privateChatUser === from || (type === "sent" && privateChatUser === to))) {
      addPrivateMessageToChat({
        from,
        message,
        timestamp,
        type: type
      }, true);
      
      privateChatMessages.scrollTop = privateChatMessages.scrollHeight;
    } else if (from !== userName) {
      // If chat is not open, show notification
      unreadPrivateMessages.add(from);
      updateOnlineUsersList();
      
      // Show browser notification
      showNotification(`New message from ${from}`, message);
    }
  });
  
  function addPrivateMessageToChat(messageData, scrollToBottom = false) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `private-message ${messageData.type}`;
    
    messageDiv.innerHTML = `
      <div class="private-message-content">
        <div class="private-message-text">${escapeHtml(messageData.message)}</div>
        <div class="private-message-time">${formatTime(messageData.timestamp)}</div>
      </div>
    `;
    
    privateChatMessages.appendChild(messageDiv);
    
    if (scrollToBottom) {
      privateChatMessages.scrollTop = privateChatMessages.scrollHeight;
    }
  }
  
  // ========== STEP 3: GROUP MANAGEMENT ==========
  socket.on("groupList", (groupListData) => {
    groups = groupListData;
    updateGroupList();
  });
  
  addGroupBtn.addEventListener("click", () => {
    const groupName = prompt("Enter group name:");
    if (!groupName) return;
    
    if (groups.includes(groupName)) {
      alert("Group already exists!");
      return;
    }
    
    socket.emit("createGroup", { 
      groupName, 
      userName,
      timestamp: new Date().toISOString()
    });
  });
  
  function joinGroup(groupName) {
    if (activeGroup === groupName) return;
    
    activeGroup = groupName;
    chatTitle.textContent = groupName;
    chatSubtitle.textContent = "Group chat";
    messageInput.disabled = false;
    sendBtn.disabled = false;
    groupInfoBtn.disabled = false;
    
    // Update active group in list
    document.querySelectorAll(".groups-list li").forEach(li => {
      li.classList.remove("active");
      if (li.querySelector("h5").textContent === groupName) {
        li.classList.add("active");
      }
    });
    
    // Clear chat and join
    chatMessages.innerHTML = "";
    displayedMessageIds.clear(); // Clear tracked messages when switching groups
    socket.emit("joinGroup", { 
      groupName, 
      userName 
    });
    
    // Request group details
    socket.emit("getGroupDetails", { groupName });
    
    showSystemMessage(`You joined "${groupName}"`);
  }
  
  function updateGroupList() {
    groupList.innerHTML = "";
    
    groups.forEach(group => {
      const li = document.createElement("li");
      li.innerHTML = `
        <div class="user-avatar-small" style="background: #${getColorFromName(group)}">
          <i class="fas fa-users"></i>
        </div>
        <div class="user-info-small">
          <h5>${group}</h5>
          <p>Group • Click to join</p>
        </div>
      `;
      
      li.addEventListener("click", () => joinGroup(group));
      groupList.appendChild(li);
    });
  }
  
  // ========== STEP 4: REAL-TIME GROUP MESSAGING ==========
  sendBtn.addEventListener("click", sendGroupMessage);
  messageInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") sendGroupMessage();
  });
  
  function sendGroupMessage() {
    const msg = messageInput.value.trim();
    if (!msg || !activeGroup) return;
    
    const messageId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const timestamp = new Date().toISOString();
    const messageData = {
      groupName: activeGroup,
      userName,
      message: msg,
      timestamp: timestamp,
      messageId: messageId
    };
    
    // Store in pending messages map (for potential retry logic)
    pendingGroupMessages.set(messageId, messageData);
    
    // Mark as displayed
    displayedMessageIds.add(messageId);
    
    // Display message immediately (optimistic update)
    addGroupMessageToChat({
      userName,
      message: msg,
      timestamp: timestamp,
      type: "sent"
    }, true);
    
    // Send to server
    socket.emit("sendMessage", messageData);
    
    messageInput.value = "";
    messageInput.focus();
  }
  
  socket.on("receiveMessage", (messageData) => {
    const { groupName, userName: senderName, message, timestamp, messageId } = messageData;
    
    // Skip if we've already displayed this message (our own optimistic update)
    if (displayedMessageIds.has(messageId)) {
      // Remove from pending if it was pending
      pendingGroupMessages.delete(messageId);
      return;
    }
    
    // Mark as displayed
    displayedMessageIds.add(messageId);
    
    if (groupName === activeGroup) {
      addGroupMessageToChat({
        userName: senderName,
        message,
        timestamp,
        type: senderName === userName ? "sent" : "received"
      }, true);
    }
  });
  
  function addGroupMessageToChat({ userName, message, timestamp, type }, scrollToBottom = false) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `message ${type}`;
    
    const displayName = type === 'sent' ? 'You' : userName;
    
    messageDiv.innerHTML = `
      <div class="message-content">
        ${type === 'received' ? `<div class="message-sender">${displayName}</div>` : ''}
        <div class="message-text">${escapeHtml(message)}</div>
        <div class="message-time">${formatTime(timestamp)}</div>
      </div>
    `;
    
    chatMessages.appendChild(messageDiv);
    
    if (scrollToBottom) {
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  }
  
  // ========== STEP 5: GROUP DETAILS & MEDIA ==========
  groupInfoBtn.addEventListener("click", () => {
    if (!activeGroup) return;
    showGroupDetails(activeGroup);
  });
  
  socket.on("groupDetails", (details) => {
    groupDetailsData[details.name] = details;
    
    if (activeGroup === details.name) {
      modalGroupName.textContent = details.name;
      modalGroupCreator.textContent = `Created by: ${details.creator}`;
      modalGroupDate.textContent = `Created on: ${new Date(details.createdAt).toLocaleString()}`;
      modalGroupMembers.textContent = `Members: ${details.memberCount || details.members.length}`;
      
      mediaItems[details.name] = details.media || [];
      updateMediaList(details.name);
    }
  });
  
  socket.on("groupMediaUpdate", ({ groupName, media }) => {
    mediaItems[groupName] = media;
    
    if (activeGroup === groupName) {
      updateMediaList(groupName);
    }
  });
  
  function showGroupDetails(groupName) {
    groupDetailsModal.classList.remove("hidden");
    
    if (groupDetailsData[groupName]) {
      const details = groupDetailsData[groupName];
      modalGroupName.textContent = details.name;
      modalGroupCreator.textContent = `Created by: ${details.creator}`;
      modalGroupDate.textContent = `Created on: ${new Date(details.createdAt).toLocaleString()}`;
      modalGroupMembers.textContent = `Members: ${details.memberCount || details.members.length}`;
      
      updateMediaList(groupName);
    }
  }
  
  closeGroupDetails.addEventListener("click", () => {
    groupDetailsModal.classList.add("hidden");
  });
  
  exitGroupBtn.addEventListener("click", () => {
    if (activeGroup && confirm(`Are you sure you want to exit ${activeGroup}?`)) {
      socket.emit("leaveGroup", { groupName: activeGroup, userName });
      activeGroup = null;
      chatTitle.textContent = "Select a chat";
      chatSubtitle.textContent = "Click on a group to start chatting";
      messageInput.disabled = true;
      sendBtn.disabled = true;
      groupInfoBtn.disabled = true;
      displayedMessageIds.clear(); // Clear tracked messages
      chatMessages.innerHTML = `
        <div class="welcome-message">
          <i class="fas fa-comments"></i>
          <h3>Welcome to CYBGROUP2</h3>
          <p>Select a group or start a private chat to begin messaging</p>
          <p class="dev-credits">Developed by Group 2: Richard Osai, Alexander Ameku, Prince Bonney, Christos Simon Esh</p>
        </div>
      `;
      groupDetailsModal.classList.add("hidden");
      showSystemMessage(`You left the group`);
    }
  });
  
  function updateMediaList(groupName) {
    groupMediaList.innerHTML = "";
    
    if (mediaItems[groupName] && mediaItems[groupName].length > 0) {
      mediaItems[groupName].forEach(media => {
        const mediaDiv = document.createElement("div");
        mediaDiv.className = "media-item";
        
        const icon = media.type === 'image' ? 'fa-image' : 
                    media.type === 'video' ? 'fa-video' : 
                    media.type === 'audio' ? 'fa-music' : 
                    media.type === 'document' ? 'fa-file' : 'fa-link';
        
        mediaDiv.innerHTML = `
          <div class="media-icon">
            <i class="fas ${icon}"></i>
          </div>
          <div class="media-info">
            <h5>${media.type.charAt(0).toUpperCase() + media.type.slice(1)} from ${media.sender}</h5>
            <p>${new Date(media.timestamp).toLocaleDateString()}</p>
            <a href="${media.url}" target="_blank" class="media-link">Open</a>
          </div>
        `;
        
        groupMediaList.appendChild(mediaDiv);
      });
    } else {
      groupMediaList.innerHTML = '<p>No media shared yet</p>';
    }
  }
  
  // ========== ADDITIONAL FEATURES ==========
  // Search functionality
  searchInput.addEventListener("input", () => {
    const searchTerm = searchInput.value.toLowerCase();
    
    document.querySelectorAll(".users-list li").forEach(li => {
      const userName = li.querySelector("h5").textContent.toLowerCase();
      li.style.display = userName.includes(searchTerm) ? "flex" : "none";
    });
    
    document.querySelectorAll(".groups-list li").forEach(li => {
      const groupName = li.querySelector("h5").textContent.toLowerCase();
      li.style.display = groupName.includes(searchTerm) ? "flex" : "none";
    });
  });
  
  // Fullscreen toggle
  toggleFullscreenBtn.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.log(`Fullscreen error: ${err.message}`);
      });
      document.body.classList.add("fullscreen");
    } else {
      document.exitFullscreen();
      document.body.classList.remove("fullscreen");
    }
  });
  
  // Logout
  logoutBtn.addEventListener("click", () => {
    if (confirm("Are you sure you want to logout?")) {
      socket.emit("userLogout", { userName });
      location.reload();
    }
  });
  
  // System messages
  socket.on("systemMessage", (message) => {
    showSystemMessage(message);
  });
  
  socket.on("userJoined", ({ groupName, userName: joinedUser }) => {
    if (activeGroup === groupName) {
      showSystemMessage(`${joinedUser} joined the group`);
      socket.emit("getGroupDetails", { groupName });
    }
  });
  
  socket.on("userLeft", ({ groupName, userName: leftUser }) => {
    if (activeGroup === groupName) {
      showSystemMessage(`${leftUser} left the group`);
      socket.emit("getGroupDetails", { groupName });
    }
  });
  
  // ========== SOCKET EVENT HANDLERS ==========
  socket.on("connect", () => {
    if (userName) {
      socket.emit("userLogin", { userName });
      if (activeGroup) {
        socket.emit("joinGroup", { groupName: activeGroup, userName });
      }
    }
    showSystemMessage("Connected to CYBGROUP2 server");
  });
  
  socket.on("disconnect", () => {
    showSystemMessage("Disconnected from server. Attempting to reconnect...");
  });
  
  socket.on("connect_error", () => {
    showSystemMessage("Connection error. Please check your internet connection.");
  });
  
  // ========== INITIALIZATION ==========
  usernameInput.focus();
  
  // Add CSS for notification toast
  const style = document.createElement('style');
  style.textContent = `
    .notification-toast {
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, #23A9F2, #1E88E5);
      color: white;
      padding: 15px 20px;
      border-radius: 8px;
      box-shadow: 0 5px 15px rgba(0,0,0,0.2);
      z-index: 3000;
      max-width: 300px;
      animation: slideInRight 0.3s ease;
    }
    
    .notification-toast.fade-out {
      animation: fadeOut 0.3s ease forwards;
    }
    
    @keyframes slideInRight {
      from {
        transform: translateX(100%);
        opacity: 0;
      }
      to {
        transform: translateX(0);
        opacity: 1;
      }
    }
    
    @keyframes fadeOut {
      from {
        opacity: 1;
        transform: translateX(0);
      }
      to {
        opacity: 0;
        transform: translateX(100%);
      }
    }
    
    .notification-toast strong {
      display: block;
      margin-bottom: 5px;
      font-size: 14px;
    }
    
    .notification-toast p {
      font-size: 13px;
      opacity: 0.9;
      margin: 0;
    }
  `;
  document.head.appendChild(style);
});