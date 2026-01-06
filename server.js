const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);


const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("Server running on port", PORT);
});

// Serve static files from public folder
app.use(express.static(path.join(__dirname, "public")));

// Store data
let users = new Map(); // socket.id -> {name, status, groups}
let groups = new Map(); // groupName -> {creator, members: Set(socket.id), createdAt, media: []}
let privateMessages = new Map(); // "user1_user2" -> [messages]
let messageIdCounter = 0; // Counter for unique message IDs

// Helper functions
function broadcastOnlineUsers() {
  const onlineUsers = Array.from(users.values())
    .filter(user => user.status === 'online')
    .map(user => ({ 
      name: user.name, 
      status: user.status
    }));
  
  io.emit("onlineUsers", onlineUsers);
}

function updateGroupDetails(groupName) {
  if (groups.has(groupName)) {
    const group = groups.get(groupName);
    const memberNames = Array.from(group.members)
      .map(id => users.get(id)?.name || "Unknown")
      .filter(Boolean);
    
    const groupDetails = {
      name: groupName,
      creator: group.creator,
      createdAt: group.createdAt,
      members: memberNames,
      media: group.media,
      memberCount: memberNames.length
    };
    
    io.to(groupName).emit("groupDetails", groupDetails);
  }
}

function generateMessageId() {
  return `${Date.now()}-${Math.floor(Math.random() * 10000)}-${messageIdCounter++}`;
}

// Socket.IO connection
io.on("connection", (socket) => {
  console.log(`🔗 User connected: ${socket.id}`);

  // 1. USER LOGIN
  socket.on("userLogin", ({ userName }) => {
    users.set(socket.id, {
      name: userName,
      status: 'online',
      groups: new Set(),
      lastSeen: new Date().toISOString()
    });
    
    console.log(`✅ ${userName} logged in`);
    
    broadcastOnlineUsers();
    io.emit("systemMessage", `${userName} joined the chat`);
    
    // Send initial data
    socket.emit("groupList", Array.from(groups.keys()));
    broadcastOnlineUsers();
  });

  // 2. GET ONLINE USERS
  socket.on("getOnlineUsers", () => {
    broadcastOnlineUsers();
  });

  // 3. GROUP MANAGEMENT
  socket.on("getGroupList", () => {
    socket.emit("groupList", Array.from(groups.keys()));
  });

  socket.on("createGroup", ({ groupName, userName, timestamp }) => {
    if (!groups.has(groupName)) {
      groups.set(groupName, {
        creator: userName,
        members: new Set([socket.id]),
        createdAt: timestamp || new Date().toISOString(),
        media: [],
        messages: []
      });
      
      const user = users.get(socket.id);
      if (user) {
        user.groups.add(groupName);
      }
      
      console.log(`📁 Group created: ${groupName} by ${userName}`);
      
      io.emit("groupList", Array.from(groups.keys()));
      io.emit("systemMessage", `${userName} created group "${groupName}"`);
      
      // Send group details to creator
      const groupDetails = {
        name: groupName,
        creator: userName,
        createdAt: groups.get(groupName).createdAt,
        members: [userName],
        media: [],
        memberCount: 1
      };
      
      socket.emit("groupDetails", groupDetails);
    } else {
      socket.emit("systemMessage", `Group "${groupName}" already exists`);
    }
  });

  socket.on("joinGroup", ({ groupName, userName }) => {
    if (groups.has(groupName)) {
      const group = groups.get(groupName);
      group.members.add(socket.id);
      socket.join(groupName);
      
      const user = users.get(socket.id);
      if (user) {
        user.groups.add(groupName);
      }
      
      console.log(`👥 ${userName} joined ${groupName}`);
      
      io.to(groupName).emit("userJoined", {
        groupName,
        userName,
        timestamp: new Date().toISOString()
      });
      
      updateGroupDetails(groupName);
      
      socket.emit("systemMessage", `You joined "${groupName}"`);
    } else {
      socket.emit("systemMessage", `Group "${groupName}" not found`);
    }
  });

  socket.on("leaveGroup", ({ groupName, userName }) => {
    if (groups.has(groupName)) {
      const group = groups.get(groupName);
      group.members.delete(socket.id);
      socket.leave(groupName);
      
      const user = users.get(socket.id);
      if (user) {
        user.groups.delete(groupName);
      }
      
      console.log(`👋 ${userName} left ${groupName}`);
      
      io.to(groupName).emit("userLeft", {
        groupName,
        userName,
        timestamp: new Date().toISOString()
      });
      
      updateGroupDetails(groupName);
      
      socket.emit("systemMessage", `You left "${groupName}"`);
    }
  });

  socket.on("getGroupDetails", ({ groupName }) => {
    if (groups.has(groupName)) {
      const group = groups.get(groupName);
      const memberNames = Array.from(group.members)
        .map(id => users.get(id)?.name || "Unknown")
        .filter(Boolean);
      
      const groupDetails = {
        name: groupName,
        creator: group.creator,
        createdAt: group.createdAt,
        members: memberNames,
        media: group.media,
        memberCount: memberNames.length
      };
      
      socket.emit("groupDetails", groupDetails);
    }
  });

  // 4. GROUP MESSAGING - FIXED DUPLICATE ISSUE
  socket.on("sendMessage", ({ groupName, userName, message, timestamp, messageId: clientMessageId }) => {
    if (groups.has(groupName)) {
      // Generate server-side message ID if client didn't provide one
      const messageId = clientMessageId || generateMessageId();
      
      const messageData = {
        groupName,
        userName,
        message,
        timestamp: timestamp || new Date().toISOString(),
        messageId: messageId,
        socketId: socket.id // Add socket ID to identify sender
      };
      
      // Store message in group history
      groups.get(groupName).messages.push(messageData);
      
      // Broadcast to everyone in the group EXCEPT the sender
      // The sender will have already displayed the message via optimistic update
      socket.to(groupName).emit("receiveMessage", messageData);
      
      console.log(`💬 ${userName} in ${groupName}: ${message} (ID: ${messageId})`);
      
      // Check for media links
      const mediaPatterns = [
        /\.(jpg|jpeg|png|gif|bmp|webp)$/i,
        /\.(mp4|avi|mov|wmv|flv|mkv)$/i,
        /\.(mp3|wav|ogg|flac)$/i,
        /(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com)/i,
        /\.(pdf|doc|docx|txt)$/i
      ];
      
      if (mediaPatterns.some(pattern => pattern.test(message))) {
        let mediaType = 'link';
        if (/\.(jpg|jpeg|png|gif|bmp|webp)$/i.test(message)) mediaType = 'image';
        if (/\.(mp4|avi|mov|wmv|flv|mkv)$/i.test(message)) mediaType = 'video';
        if (/\.(mp3|wav|ogg|flac)$/i.test(message)) mediaType = 'audio';
        if (/(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com)/i.test(message)) mediaType = 'video';
        if (/\.(pdf|doc|docx|txt)$/i.test(message)) mediaType = 'document';
        
        const mediaItem = {
          type: mediaType,
          url: message,
          sender: userName,
          timestamp: new Date().toISOString()
        };
        
        groups.get(groupName).media.push(mediaItem);
        
        io.to(groupName).emit("groupMediaUpdate", {
          groupName,
          media: groups.get(groupName).media
        });
      }
    }
  });

  // 5. PRIVATE MESSAGING - FIXED DUPLICATE ISSUE
  socket.on("privateMessage", ({ from, to, message, timestamp, messageId: clientMessageId }) => {
    // Generate server-side message ID if client didn't provide one
    const messageId = clientMessageId || generateMessageId();
    
    const messageData = {
      from,
      to,
      message,
      timestamp: timestamp || new Date().toISOString(),
      messageId: messageId,
      socketId: socket.id
    };
    
    const chatKey = [from, to].sort().join("_");
    if (!privateMessages.has(chatKey)) {
      privateMessages.set(chatKey, []);
    }
    privateMessages.get(chatKey).push(messageData);
    
    // Find recipient socket ID
    let recipientSocketId = null;
    for (let [id, user] of users) {
      if (user.name === to && user.status === 'online') {
        recipientSocketId = id;
        break;
      }
    }
    
    // Send to recipient if online
    if (recipientSocketId) {
      io.to(recipientSocketId).emit("privateMessage", messageData);
    }
    
    // Send back to sender (for confirmation) but only if it's not the same socket
    // This prevents the sender from receiving their own message back
    if (recipientSocketId !== socket.id) {
      socket.emit("privateMessage", {
        ...messageData,
        type: "sent"
      });
    }
    
    console.log(`🔒 Private ${from} → ${to}: ${message} (ID: ${messageId})`);
  });

  socket.on("addMedia", ({ groupName, media }) => {
    if (groups.has(groupName)) {
      groups.get(groupName).media.push(media);
      
      io.to(groupName).emit("groupMediaUpdate", {
        groupName,
        media: groups.get(groupName).media
      });
      
      console.log(`📎 Media added to ${groupName} by ${media.sender}`);
    }
  });

  // 6. DISCONNECT HANDLING
  socket.on("disconnect", () => {
    const user = users.get(socket.id);
    
    if (user) {
      console.log(`❌ ${user.name} disconnected`);
      
      user.status = 'offline';
      user.lastSeen = new Date().toISOString();
      
      user.groups.forEach(groupName => {
        if (groups.has(groupName)) {
          const group = groups.get(groupName);
          group.members.delete(socket.id);
          
          io.to(groupName).emit("userLeft", {
            groupName,
            userName: user.name,
            timestamp: new Date().toISOString()
          });
          
          updateGroupDetails(groupName);
        }
      });
      
      broadcastOnlineUsers();
    }
  });

  socket.on("userLogout", ({ userName }) => {
    const user = users.get(socket.id);
    if (user) {
      console.log(`🚪 ${userName} logged out`);
      
      user.groups.forEach(groupName => {
        if (groups.has(groupName)) {
          const group = groups.get(groupName);
          group.members.delete(socket.id);
          
          io.to(groupName).emit("userLeft", {
            groupName,
            userName: user.name,
            timestamp: new Date().toISOString()
          });
          
          updateGroupDetails(groupName);
        }
      });
      
      users.delete(socket.id);
      broadcastOnlineUsers();
      io.emit("systemMessage", `${userName} left the chat`);
    }
  });
});

server.listen(PORT, () => {
  console.log("=".repeat(60));
  console.log(`🚀 CYBGROUP2 - Distributed Communication System`);
  console.log(`📍 Server: http://localhost:${PORT}`);
  console.log("👥 Developed by Group 2:");
  console.log("   Richard Osai | Alexander Ameku");
  console.log("   Prince Bonney | Christos Simon Esh");
  console.log("=".repeat(60));
});