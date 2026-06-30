/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { nanoid } from 'nanoid';
import { ArrowLeft, Video, Phone, MoreVertical, Smile, Paperclip, DollarSign, Camera, Mic, MicOff, VideoOff, Volume2, Check, CheckCheck, Send, Lock, Share2, Trash2, Download, X, ImageIcon, Headphones, Settings, RefreshCw, LogOut } from 'lucide-react';
import { motion, PanInfo, AnimatePresence } from 'motion/react';

type Message = { id: string, sender: string, message: string, image?: string, status: 'sent' | 'delivered' | 'read', timestamp: number, roomId: string, reaction?: string | null, replyTo?: { id: string, sender: string, message: string } };

export default function App() {
  const socketRef = useRef<Socket | null>(null);
  const urlParams = new URLSearchParams(window.location.search);
  const roomIdFromUrl = urlParams.get('r') || urlParams.get('roomId');
  const invitedBy = urlParams.get('invitedBy');

  const [roomId, setRoomId] = useState<string | null>(null);
  const roomIdRef = useRef(roomId);
  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);
  const [username, setUsername] = useState(localStorage.getItem('chatUsername') || '');
  const usernameRef = useRef(username);
  useEffect(() => {
    usernameRef.current = username;
  }, [username]);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<Record<string, { status: 'online' | 'offline', lastSeen?: number }>>({});
  const [userProfiles, setUserProfiles] = useState<Record<string, { dp: string | null }>>({});
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [activeReactionMsg, setActiveReactionMsg] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isStealthMode, setIsStealthMode] = useState(true);
  const [tapCount, setTapCount] = useState(0);
  const [selectedBox, setSelectedBox] = useState<number | null>(null);
  const [viewingDp, setViewingDp] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  const [isLiveChatMode, setIsLiveChatMode] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);

  const [isHandsFree, setIsHandsFree] = useState(false);

  const [dragProgress, setDragProgress] = useState(0);
  const [isWaveActive, setIsWaveActive] = useState(false);
  const [driftingEmojis, setDriftingEmojis] = useState<{ id: string, emoji: string }[]>([]);
  const [isEmojiPaletteOpen, setIsEmojiPaletteOpen] = useState(false);

  const [callStatus, setCallStatus] = useState<'idle' | 'calling' | 'incoming' | 'connected'>('idle');
  const [incomingCallInfo, setIncomingCallInfo] = useState<{ callerUsername: string, offer: RTCSessionDescriptionInit } | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const callingVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const iceCandidatesBuffer = useRef<RTCIceCandidateInit[]>([]);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    if (tapCount > 0) {
      timeout = setTimeout(() => setTapCount(0), 1000); // reset if no taps within 1s
    }
    if (tapCount >= 3) {
      setIsStealthMode(false);
      setTapCount(0);
      setSelectedBox(null);
    }
    return () => clearTimeout(timeout);
  }, [tapCount]);

  const [nickName, setNickName] = useState(username || `User_${nanoid(4)}`);
  const [dp, setDp] = useState<string | null>(localStorage.getItem('chatDp'));
  const [copied, setCopied] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, typingUsers]);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleResize = () => {
      if (window.visualViewport && containerRef.current) {
         containerRef.current.style.height = `${window.visualViewport.height}px`;
      }
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      }, 50);
    };
    
    // Listen to visualViewport resize for better mobile keyboard handling
    window.visualViewport?.addEventListener('resize', handleResize);
    window.addEventListener('resize', handleResize);
    handleResize(); // trigger once immediately
    
    return () => {
        window.visualViewport?.removeEventListener('resize', handleResize);
        window.removeEventListener('resize', handleResize);
    }
  }, []);

  // Typing indicator - throttled
  const lastTypingEmit = useRef<number>(0);
  useEffect(() => {
    if (socketRef.current && roomId && message.length > 0) {
      const now = Date.now();
      if (now - lastTypingEmit.current > 2000) {
        socketRef.current.emit('typing', { roomId, username });
        lastTypingEmit.current = now;
      }
      const timer = setTimeout(() => {
        socketRef.current?.emit('stop-typing', { roomId, username });
      }, 3000);
      return () => clearTimeout(timer);
    } else if (socketRef.current && roomId) {
      socketRef.current.emit('stop-typing', { roomId, username });
    }
  }, [message, roomId, username]);

  useEffect(() => {
    if (callStatus === 'calling') {
      if (callingVideoRef.current && localStreamRef.current) {
        callingVideoRef.current.srcObject = localStreamRef.current;
      }
    } else if (callStatus === 'connected') {
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }
  }, [callStatus]);

  useEffect(() => {
    if (callStatus === 'connected' && remoteVideoRef.current && peerConnectionRef.current) {
      // The ontrack handler already sets this, but we can double check here
    }
  }, [callStatus]);

  // Safety join if already connected
  useEffect(() => {
    if (socketConnected && !roomId && roomIdFromUrl && username) {
      console.log(`[DEBUG] Safety join triggered for room ${roomIdFromUrl}`);
      joinRoom(roomIdFromUrl, username);
    }
  }, [socketConnected, roomId, roomIdFromUrl, username]);

  useEffect(() => {
    if (callStatus === 'connected' && remoteVideoRef.current) {
        remoteVideoRef.current.volume = 1.0;
        remoteVideoRef.current.muted = false;
        
        // Attempt to play explicitly in case of autoplay restrictions
        remoteVideoRef.current.play().catch(e => {
            console.warn("Autoplay failed initially, will resume on interaction:", e);
        });
    }

    const resumeAudio = () => {
      if (callStatus === 'connected' && remoteVideoRef.current) {
        remoteVideoRef.current.volume = 1.0;
        remoteVideoRef.current.muted = false;
        remoteVideoRef.current.play().catch(e => {
          console.log("Audio play blocked on interaction fallback:", e);
        });
      }
    };

    if (callStatus === 'connected') {
      window.addEventListener('click', resumeAudio);
      window.addEventListener('touchstart', resumeAudio);
    }

    return () => {
      window.removeEventListener('click', resumeAudio);
      window.removeEventListener('touchstart', resumeAudio);
    };
  }, [callStatus]);

  const handleDpChange = (e: any) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const imageUrl = event.target?.result as string;
        setDp(imageUrl);
        localStorage.setItem('chatDp', imageUrl);
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  useEffect(() => {
    socketRef.current = io();
    const socket = socketRef.current;
    
    socket.on('connect', () => {
      setSocketConnected(true);
      let storedUsername = localStorage.getItem('chatUsername');
      const targetRoomId = roomIdFromUrl || localStorage.getItem('chatRoomId');
      
      console.log(`[DEBUG] Connected. targetRoomId: ${targetRoomId}, storedUsername: ${storedUsername}`);
      
      if (roomIdFromUrl && !storedUsername) {
        storedUsername = `Guest_${nanoid(4)}`;
        localStorage.setItem('chatUsername', storedUsername);
        setUsername(storedUsername);
      }
      
      if (targetRoomId && storedUsername) {
        joinRoom(targetRoomId, storedUsername);
      }
    });

    socket.on('receive-message', (data: Message) => {
      console.log('[DEBUG] Client received new message:', { ...data, image: data.image ? '[IMAGE]' : undefined });
      
      setMessages((prev) => {
        if (prev.some(m => m.id === data.id)) return prev;
        const newMessages = [...prev, data];
        console.log('[DEBUG] Updated local messages, now count:', newMessages.length);
        return newMessages;
      });

      if (data.sender !== usernameRef.current) {
        if (document.hasFocus()) {
           socket.emit('message-read', { id: data.id, roomId: data.roomId });
        } else {
           socket.emit('message-delivered', { id: data.id, roomId: data.roomId });
        }
      }
    });

    socket.on('chat-history', (history: Message[]) => {
      console.log('[DEBUG] Received chat-history:', history);
      setMessages(history);
      
      // Mark all unread messages from others as read if focused
      if (document.hasFocus()) {
          history.forEach(msg => {
              if (msg.sender !== usernameRef.current && msg.status !== 'read') {
                  socket.emit('message-read', { id: msg.id, roomId: msg.roomId });
              }
          });
      }
    });

    socket.on('message-status-update', (data: { id: string, status: 'delivered' | 'read' }) => {
      setMessages((prev) => prev.map(m => m.id === data.id ? { ...m, status: data.status } : m));
    });

    socket.on('message-reacted', (data: { id: string, reaction: string | null }) => {
      setMessages(prev => prev.map(m => m.id === data.id ? { ...m, reaction: data.reaction } : m));
    });

    socket.on('message-deleted', (id: string) => {
      setMessages(prev => prev.filter(m => m.id !== id));
    });

    socket.on('profile-updated', (data: { oldUsername: string, newUsername: string, dp: string | null }) => {
        setMessages(prev => prev.map(m => m.sender === data.oldUsername ? {...m, sender: data.newUsername} : m));
        setOnlineUsers(prev => {
           const next = {...prev};
           if (next[data.oldUsername]) {
               next[data.newUsername] = next[data.oldUsername];
               if (data.oldUsername !== data.newUsername) {
                   delete next[data.oldUsername];
               }
           }
           return next;
        });
        setUserProfiles(prev => {
           const next = {...prev};
           next[data.newUsername] = { dp: data.dp };
           if (data.oldUsername !== data.newUsername) {
               delete next[data.oldUsername];
           }
           return next;
        });
    });

    socket.on('user-status', (data: { username: string, status: 'online' | 'offline', lastSeen?: number, dp?: string | null }) => {
      console.log('[DEBUG] Received user-status:', data);
      setOnlineUsers(prev => {
        const next = { ...prev, [data.username]: { status: data.status, lastSeen: data.lastSeen } };
        console.log('[DEBUG] Updated onlineUsers:', next);
        return next;
      });
      setUserProfiles(prev => {
        const next = { ...prev };
        next[data.username] = { dp: data.dp || null };
        return next;
      });
    });

    socket.on('user-typing', (typingUsername) => {
      if (typingUsername !== usernameRef.current) {
        setTypingUsers(prev => {
          if (!prev.includes(typingUsername)) return [...prev, typingUsername];
          return prev;
        });
      }
    });

    socket.on('user-stop-typing', (typingUsername) => {
      if (typingUsername !== usernameRef.current) {
        setTypingUsers(prev => prev.filter(u => u !== typingUsername));
      }
    });

    socket.on('call-offer', async (data: { callerUsername: string, offer: RTCSessionDescriptionInit, roomId: string, isLiveChat?: boolean }) => {
       if (data.roomId === roomIdRef.current && data.callerUsername !== usernameRef.current) {
           setIncomingCallInfo({ callerUsername: data.callerUsername, offer: data.offer });
           
           if (data.isLiveChat) {
              // Auto-answer logic for live chat
              setIsLiveChatMode(true);
              try {
                if (localStreamRef.current) {
                    localStreamRef.current.getTracks().forEach(track => track.stop());
                }
                // Auto-answer uses audio-only for Live Chat
                const stream = await navigator.mediaDevices.getUserMedia({ 
                  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, 
                  video: false
                });

                // Ensure all audio tracks are explicitly enabled
                stream.getAudioTracks().forEach(track => { track.enabled = true; });

                localStreamRef.current = stream;
                setCallStatus('connected');
                
                const pc = new RTCPeerConnection({ 
                  iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' }
                  ] 
                });
                peerConnectionRef.current = pc;
                setupPeerConnectionListeners(pc);
                
                stream.getTracks().forEach(track => pc.addTrack(track, stream));
                
                pc.ontrack = (event) => {
                  if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== event.streams[0]) {
                    remoteVideoRef.current.srcObject = event.streams[0];
                  }
                };
                
                pc.onicecandidate = (event) => {
                  if (event.candidate && socketRef.current) {
                    socketRef.current.emit('new-ice-candidate', { candidate: event.candidate, roomId: data.roomId });
                  }
                };

                await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                socketRef.current?.emit('call-answer', { answer, roomId: data.roomId });
              } catch (err) {
                console.error("Error auto-answering live chat", err);
                setCallStatus('idle');
                setIsLiveChatMode(false);
              }
           } else {
              setIsLiveChatMode(false);
              setCallStatus('incoming');
           }
       }
    });

    socket.on('call-answer', async (data: { answer: RTCSessionDescriptionInit, roomId: string }) => {
       if (data.roomId === roomIdRef.current && peerConnectionRef.current) {
           await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(data.answer));
           setCallStatus('connected');
           // Flush buffered candidates
           while (iceCandidatesBuffer.current.length > 0) {
             const candidate = iceCandidatesBuffer.current.shift();
             if (candidate) {
               await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(candidate));
             }
           }
       }
    });

    socket.on('new-ice-candidate', async (data: { candidate: RTCIceCandidateInit, roomId: string }) => {
       if (data.roomId === roomIdRef.current) {
           if (peerConnectionRef.current && peerConnectionRef.current.remoteDescription) {
               try {
                   await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(data.candidate));
               } catch (e) {
                   console.error('Error adding received ice candidate', e);
               }
           } else {
               iceCandidatesBuffer.current.push(data.candidate);
           }
       }
    });

    socket.on('end-call', () => {
       if (peerConnectionRef.current) {
         peerConnectionRef.current.close();
         peerConnectionRef.current = null;
       }
       if (localStreamRef.current) {
         localStreamRef.current.getTracks().forEach(t => t.stop());
         localStreamRef.current = null;
       }
       setCallStatus('idle');
       setIncomingCallInfo(null);
    });

    socket.on('live-chat-reaction', (data: { emoji: string }) => {
      console.log(`[DEBUG] Received reaction: ${data.emoji}`);
      const id = nanoid();
      setDriftingEmojis(prev => [...prev, { id, emoji: data.emoji }]);
      setTimeout(() => {
        setDriftingEmojis(prev => prev.filter(e => e.id !== id));
      }, 3000);
    });

    return () => {
      socket.off('connect');
      socket.off('receive-message');
      socket.off('message-status-update');
      socket.off('user-status');
      socket.off('user-typing');
      socket.off('user-stop-typing');
      socket.off('chat-history');
      socket.off('message-reacted');
      socket.off('message-deleted');
      socket.off('call-offer');
      socket.off('call-answer');
      socket.off('new-ice-candidate');
      socket.off('end-call');
      socket.disconnect();
    };
  }, []); 

  const joinRoom = (rId: string, name: string) => {
    console.log(`[DEBUG] Joining room ${rId} as ${name}`);
    if (name.trim()) {
      localStorage.setItem('chatUsername', name);
      localStorage.setItem('chatRoomId', rId);
      
      // Keep URL clean by hiding the roomId to prevent shoulder surfing / history tracking
      window.history.replaceState({}, '', '/');
      
      setRoomId(rId);
      setUsername(name);
      console.log(`[DEBUG] Emitted join-room:`, { roomId: rId, username: name });
      socketRef.current?.emit('join-room', { roomId: rId, username: name, dp: localStorage.getItem('chatDp') });
    }
  };

  const handleImageUpload = (e: any) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64Image = event.target?.result as string;
        if (socketRef.current && roomId) {
          const newMessage: Message = { 
              id: nanoid(), 
              sender: username, 
              message: '', // optional text or empty
              image: base64Image,
              status: 'sent', 
              timestamp: Date.now(), 
              roomId,
              replyTo: replyingTo ? { id: replyingTo.id, sender: replyingTo.sender, message: replyingTo.message } : undefined
          };
          socketRef.current.emit('send-message', newMessage);
          setMessages(prev => [...prev, newMessage]);
          setReplyingTo(null);
        }
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  const createRoom = () => {
    const newRoomId = nanoid(10);
    console.log(`[DEBUG] Creating room ${newRoomId}`);
    // Hide the creation parameters as well
    window.history.replaceState({}, '', '/');
    joinRoom(newRoomId, username);
  };

  const sendMessage = (e: any) => {
    e.preventDefault();
    console.log(`[DEBUG] Sending message in room ${roomId}:`, message);
    if (socketRef.current && roomId && message) {
      const newMessage: Message = { 
          id: nanoid(), 
          sender: username, 
          message, 
          status: 'sent', 
          timestamp: Date.now(), 
          roomId,
          replyTo: replyingTo ? { id: replyingTo.id, sender: replyingTo.sender, message: replyingTo.message } : undefined
      };
      socketRef.current.emit('send-message', newMessage);
      setMessages(prev => [...prev, newMessage]);
      setMessage('');
      setReplyingTo(null);
      if (inputRef.current) {
        inputRef.current.style.height = 'auto';
      }
      // Keep focus on input to prevent keyboard from closing on mobile
      setTimeout(() => {
        inputRef.current?.focus();
      }, 0);
    }
  };

  const reactToMessage = (msgId: string, reaction: string, roomId: string, isToggle: boolean = false) => {
      socketRef.current?.emit('react-message', { id: msgId, reaction, roomId, isToggle });
  }

  const deleteMessage = (msgId: string) => {
      if (socketRef.current && roomId) {
          socketRef.current.emit('delete-message', { id: msgId, roomId });
      }
      setActiveReactionMsg(null);
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsStealthMode(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleFocus = () => {
       if (!isStealthMode) {
           document.title = 'WhatsApp Clone';
       }
       if (!socketRef.current || !roomId) return;
       // mark unread messages as read
       messages.forEach(msg => {
          if (msg.sender !== username && msg.status !== 'read') {
              socketRef.current?.emit('message-read', { id: msg.id, roomId: msg.roomId });
          }
       });
    };
    
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [messages, username, roomId, isStealthMode]);

  useEffect(() => {
      if (isStealthMode) {
          document.title = '404 Not Found';
          return;
      }
      
      if (!document.hasFocus()) {
          const unreadCount = messages.filter(m => m.sender !== username && m.status !== 'read').length;
          if (unreadCount > 0) {
              document.title = `(${unreadCount}) New message${unreadCount > 1 ? 's' : ''}`;
          } else {
              document.title = 'WhatsApp Clone';
          }
      } else {
          document.title = 'WhatsApp Clone';
      }
  }, [messages, username, isStealthMode]);

  const getPartnerStatus = () => {
    // Find the partner specifically
    const partnerEntry = Object.entries(onlineUsers).find(([name]) => name !== username);
    if (!partnerEntry) return 'Waiting for partner...';
    
    if (typingUsers.includes(partnerEntry[0])) return 'typing...';
    
    const [name, info]: [string, any] = partnerEntry;
    if (info.status === 'online') return 'Online';
    
    // Fallback: if not online, maybe they haven't joined yet, 
    // but the session persists.
    if (!info.lastSeen) return 'Offline';
    return `Last seen ${new Date(info.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  };

  const MessageStatusIcon = ({ status }: { status: Message['status'] }) => {
    return (
      <AnimatePresence mode="wait">
        <motion.span
          key={status}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.5, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 400, damping: 25 }}
          className="inline-block ml-1"
        >
          {status === 'sent' && <Check size={14} className="text-neutral-400" />}
          {status === 'delivered' && <CheckCheck size={14} className="text-neutral-400" />}
          {status === 'read' && <CheckCheck size={14} className="text-sky-400" />}
        </motion.span>
      </AnimatePresence>
    );
  };


  const sendEmoji = (emoji: string) => {
    const id = nanoid();
    setDriftingEmojis(prev => [...prev, { id, emoji }]);
    setTimeout(() => {
      setDriftingEmojis(prev => prev.filter(e => e.id !== id));
    }, 2000);
    // In a real app, emit to socket
    if (socketRef.current && roomId) {
      socketRef.current.emit('live-chat-reaction', { emoji, roomId });
    }
    setIsEmojiPaletteOpen(false);
  };

  const toggleMic = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
      setIsMuted(!isMuted);
    }
  };

  const sendWave = () => {
    setIsWaveActive(true);
    setTimeout(() => setIsWaveActive(false), 2000);
    // In a real app, this would emit an event to the other person
  };

  const toggleCamera = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
      setIsVideoOff(!isVideoOff);
    }
  };

  const startLiveChat = async () => {
    setIsLiveChatMode(true);
    if (!roomId) return;
    try {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
      }
      // Live Chat is now AUDIO ONLY for that "chat" vibe and no video confusion
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: 48000
        }, 
        video: false
      });

      // Ensure audio track is enabled
      stream.getAudioTracks().forEach(track => { track.enabled = true; });

      localStreamRef.current = stream;
      setCallStatus('connected');
      
      const pc = new RTCPeerConnection({ 
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' }
        ] 
      });
      peerConnectionRef.current = pc;
      setupPeerConnectionListeners(pc);
      
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      
      pc.ontrack = (event) => {
        if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== event.streams[0]) {
          remoteVideoRef.current.srcObject = event.streams[0];
        }
      };
      
      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current) {
          socketRef.current.emit('new-ice-candidate', { candidate: event.candidate, roomId });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socketRef.current?.emit('call-offer', { offer, roomId, callerUsername: username, isLiveChat: true });
    } catch (err) {
      console.error("Error starting live chat", err);
      setCallStatus('idle');
      setIsLiveChatMode(false);
    }
  };

  const endCallLocally = () => {
    if (peerConnectionRef.current) {
      peerConnectionRef.current.oniceconnectionstatechange = null;
      peerConnectionRef.current.ontrack = null;
      peerConnectionRef.current.onicecandidate = null;
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(t => t.stop());
      localStreamRef.current = null;
    }
    setCallStatus('idle');
    setIncomingCallInfo(null);
    setIsMuted(false);
    setIsVideoOff(false);
    setIsLiveChatMode(false);
    iceCandidatesBuffer.current = [];
  };

  const setupPeerConnectionListeners = (pc: RTCPeerConnection) => {
    pc.oniceconnectionstatechange = () => {
      console.log("[DEBUG] ICE Connection State:", pc.iceConnectionState);
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'closed') {
        endCallLocally();
      }
    };
  };

  const startVideoCall = async () => {
     setIsLiveChatMode(false);
     if (!roomId) return;
     try {
       if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
         throw new Error("MediaDevices API not supported in this browser or context (requires HTTPS).");
       }
       // Optimized for performance and stability
       const stream = await navigator.mediaDevices.getUserMedia({ 
         audio: {
           echoCancellation: true,
           noiseSuppression: true,
           autoGainControl: true
         }, 
         video: { 
           width: { ideal: 640 }, 
           height: { ideal: 360 },
           frameRate: { max: 24 }
         } 
       });

       // Ensure all tracks are enabled
       stream.getTracks().forEach(track => { track.enabled = true; });

       localStreamRef.current = stream;
       setCallStatus('calling');
       
       const pc = new RTCPeerConnection({ 
         iceServers: [
           { urls: 'stun:stun.l.google.com:19302' },
           { urls: 'stun:stun1.l.google.com:19302' },
           { urls: 'stun:stun2.l.google.com:19302' }
         ] 
       });
       peerConnectionRef.current = pc;
       setupPeerConnectionListeners(pc);
       
       stream.getTracks().forEach(track => pc.addTrack(track, stream));
       
       pc.ontrack = (event) => {
         if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== event.streams[0]) {
           remoteVideoRef.current.srcObject = event.streams[0];
         }
       };
       
       pc.onicecandidate = (event) => {
         if (event.candidate && socketRef.current) {
           socketRef.current.emit('new-ice-candidate', { roomId, candidate: event.candidate });
         }
       };

       pc.ontrack = (event) => {
         if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== event.streams[0]) {
           remoteVideoRef.current.srcObject = event.streams[0];
         }
       };

       const offer = await pc.createOffer();
       await pc.setLocalDescription(offer);
       
       socketRef.current?.emit('call-offer', { roomId, callerUsername: usernameRef.current, offer, isLiveChat: false });
     } catch (e: any) {
       console.error("Error starting call", e);
       let errorMsg = "Could not start video call.";
       if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || e.message?.toLowerCase().includes('permission')) {
         errorMsg = "Camera/Microphone access denied.\n\nTo fix this:\n1. Click the 'Lock' icon in your browser address bar and allow Camera & Microphone.\n2. In AI Studio, click 'Open in New Tab' at the top right of the preview.\n3. Verify you are using HTTPS.";
       } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
         errorMsg = "Camera or Microphone not found. Please connect your devices.";
       } else {
         errorMsg = `Error: ${e.message || "Unknown error occurred"}`;
       }
       alert(errorMsg);
       endCallLocally();
     }
  };

  const answerCall = async () => {
    if (!roomId || !incomingCallInfo) return;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("MediaDevices API not supported in this browser or context.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }, 
        video: { 
          width: { ideal: 640 }, 
          height: { ideal: 360 },
          frameRate: { max: 24 }
        }
      });

      // Ensure all tracks are enabled
      stream.getTracks().forEach(track => { track.enabled = true; });

      localStreamRef.current = stream;
      setCallStatus('connected');
      
      const pc = new RTCPeerConnection({ 
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' }
        ] 
      });
      peerConnectionRef.current = pc;
      setupPeerConnectionListeners(pc);
      
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      
      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current) {
          socketRef.current.emit('new-ice-candidate', { roomId, candidate: event.candidate });
        }
      };

      pc.ontrack = (event) => {
        if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== event.streams[0]) {
          remoteVideoRef.current.srcObject = event.streams[0];
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(incomingCallInfo.offer));
      
      // Flush buffered candidates
      while (iceCandidatesBuffer.current.length > 0) {
        const candidate = iceCandidatesBuffer.current.shift();
        if (candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      
      socketRef.current?.emit('call-answer', { roomId, answer });
    } catch (e: any) {
      console.error("Error answering call", e);
      let errorMsg = "Could not answer video call.";
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || e.message?.toLowerCase().includes('permission')) {
        errorMsg = "Camera/Microphone access denied. Please enable them to answer the video call. Try opening in a new tab.";
      }
      alert(errorMsg);
      endCallLocally();
    }
  };

  const declineCall = () => {
    socketRef.current?.emit('end-call', { roomId });
    endCallLocally();
  };

  if (isStealthMode) {
    return (
      <AnimatePresence mode="wait">
        <motion.div 
          key="stealth-page"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="flex flex-col h-[100dvh] w-full bg-white text-black items-center justify-start select-none z-[1000]" 
          style={{ position: 'fixed', inset: 0, fontFamily: 'serif' }}
        >
            <div className="w-full max-w-2xl px-10 mt-[15%] text-center pointer-events-none">
                <h1 className="text-3xl font-bold mb-4 tracking-tight">404 Not Found</h1>
                <hr className="border-t border-gray-200 w-full mb-4" />
                <p className="text-sm text-gray-800">nginx</p>
            </div>
            
            {/* The "secret" boxes - smaller as requested */}
            <div className="mt-auto mb-10 w-full flex flex-col items-center gap-3 relative z-[1010]">
              <div className="flex justify-center gap-5">
                {[0, 1, 2].map((idx) => (
                  <motion.div 
                    key={idx}
                    whileTap={{ scale: 0.9 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedBox(selectedBox === idx ? null : idx);
                    }}
                    className={`w-5 h-5 border rounded transition-all cursor-pointer flex items-center justify-center ${selectedBox === idx ? 'bg-gray-100 border-gray-400 shadow-inner' : 'bg-gray-50/20 border-gray-200 hover:border-gray-300'}`}
                  >
                    <AnimatePresence>
                      {selectedBox === idx && (
                        <motion.div 
                          initial={{ opacity: 0, scale: 0.5 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0 }}
                          className="w-2 h-2 bg-gray-500 rounded-full" 
                        />
                      )}
                    </AnimatePresence>
                  </motion.div>
                ))}
              </div>
            </div>

            {/* Hidden tap area for the 3-tap gesture */}
            <div 
              className="fixed inset-0 z-[1005] pointer-events-auto bg-transparent cursor-default" 
              onClick={() => {
                if (selectedBox === 1) {
                  setTapCount(prev => prev + 1);
                }
              }}
            />
        </motion.div>
      </AnimatePresence>
    );
  }

  if (!roomId) {
    if (socketConnected && roomIdFromUrl && localStorage.getItem('chatUsername')) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-[#0b141a]">
                <div className="w-16 h-16 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-6"></div>
                <h1 className="text-2xl font-bold mb-2 text-white/90">Joining Chat</h1>
                <p className="text-[#8696a0]">Connecting securely to the room...</p>
            </div>
        );
    }
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-neutral-900">
        <h1 className="text-4xl font-bold text-white mb-2">Join Chat</h1>
        {invitedBy && (
            <div className="bg-neutral-800 p-6 rounded-2xl mb-8 text-center border border-neutral-700">
                <p className="text-neutral-300 mb-2">You are invited to chat with</p>
                <p className="text-2xl text-blue-400 font-bold">{decodeURIComponent(invitedBy)}</p>
            </div>
        )}
        <input
          type="text"
          className="border border-neutral-700 bg-neutral-800 text-white p-4 rounded-xl mb-6 w-full max-w-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="Enter your nickname to join..."
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <button
          className="px-10 py-4 bg-blue-600 text-white rounded-xl shadow-lg hover:bg-blue-700 transition w-full max-w-xs font-semibold"
          onClick={() => {
              const nameToUse = username.trim() ? username : `Guest_${nanoid(4)}`;
              setUsername(nameToUse);
              localStorage.setItem('chatUsername', nameToUse);
              
              if (roomIdFromUrl) {
                  joinRoom(roomIdFromUrl, nameToUse);
              } else {
                  createRoom();
              }
          }}
        >
          {roomIdFromUrl ? 'Join Chat' : 'Create Room'}
        </button>
      </div>
    );
  }

  const partnerName = Object.entries(onlineUsers).find(([name]) => name !== username)?.[0] || (invitedBy && invitedBy !== username ? invitedBy : 'Chat Room');
  const partnerDp = userProfiles[partnerName]?.dp || null;

  return (
    <div ref={containerRef} className="flex flex-col h-[100dvh] w-full bg-[#0b141a] text-neutral-100 font-sans" style={{ position: 'fixed', inset: 0 }}>
      {/* Video Call Screens - Only visible in full call mode */}
      <div className={`absolute inset-0 z-50 bg-black flex flex-col items-center justify-center transition-opacity duration-500 ${callStatus === 'connected' && !isLiveChatMode ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
        <video 
          ref={remoteVideoRef} 
          autoPlay 
          playsInline 
          className={`w-full h-full object-cover transition-all duration-1000 ${(callStatus === 'connected' && !isLiveChatMode) ? 'opacity-100 scale-100' : 'opacity-0 scale-110'}`}
        />

        {/* Premium Vignette & Overlays */}
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-black/60 via-transparent to-black/30 z-10" />

        {/* Premium Blur Background for Live Chat */}
        {callStatus === 'connected' && isLiveChatMode && (
          <div className="absolute inset-0 z-0 bg-[#060b0d]">
             <motion.div 
               initial={{ opacity: 0 }}
               animate={{ opacity: 0.5 }}
               className="absolute inset-0 bg-cover bg-center scale-150 blur-[120px]"
               style={{ backgroundImage: partnerDp ? `url(${partnerDp})` : `url(https://api.dicebear.com/7.x/avataaars/svg?seed=${partnerName})` }}
             />
             <div className="absolute inset-0 bg-neutral-950/40" />
             <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(59,130,246,0.1),transparent_70%)]" />
          </div>
        )}
        
        {/* Status indicator */}
        <div className="absolute top-8 left-8 flex flex-col gap-4 z-20">
          <div className="flex items-center gap-3 bg-black/40 backdrop-blur-xl px-4 py-2 rounded-2xl border border-white/10 shadow-2xl">
            <div className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.8)]" />
            <span className="text-[11px] font-black uppercase tracking-[0.2em] text-white">Live HD</span>
            <div className="w-px h-3 bg-white/20 mx-1" />
            <span className="text-[10px] text-white/60 font-medium">Enhanced Audio</span>
          </div>
        </div>

        <motion.div 
          drag 
          dragConstraints={containerRef}
          className="absolute top-4 right-4 w-32 h-44 bg-neutral-800 rounded-2xl overflow-hidden shadow-2xl border border-white/20 cursor-move z-10 group"
        >
          <video 
            ref={localVideoRef} 
            autoPlay 
            playsInline 
            muted 
            className={`w-full h-full object-cover local-video-preview transition-opacity ${isVideoOff ? 'opacity-0' : 'opacity-100'}`}
          />
          {isVideoOff && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-900">
               <VideoOff size={32} className="text-zinc-600" />
            </div>
          )}
          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <span className="text-[10px] text-white/60 font-medium">Drag me</span>
          </div>
        </motion.div>

        {/* Control Bar */}
        <div className="absolute bottom-10 flex items-center gap-6 bg-white/10 backdrop-blur-xl border border-white/10 p-5 rounded-3xl shadow-2xl">
           <button 
             onClick={toggleMic} 
             className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${isMuted ? 'bg-red-500 text-white' : 'bg-white/10 text-white hover:bg-white/20'}`}
           >
              {isMuted ? <MicOff size={22} /> : <Mic size={22} />}
           </button>
           
           <button 
             onClick={declineCall} 
             className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center hover:bg-red-600 transition shadow-[0_0_20px_rgba(239,68,68,0.4)] hover:scale-105 active:scale-95"
           >
              <Phone className="rotate-[135deg]" size={28} />
           </button>

           <button 
             onClick={toggleCamera} 
             className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${isVideoOff ? 'bg-red-500 text-white' : 'bg-white/10 text-white hover:bg-white/20'}`}
           >
              {isVideoOff ? <VideoOff size={22} /> : <Video size={22} />}
           </button>
        </div>
      </div>

      <AnimatePresence>
         {callStatus === 'incoming' && incomingCallInfo && (
            <motion.div 
               initial={{ y: -100, opacity: 0, scale: 0.9 }}
               animate={{ y: 0, opacity: 1, scale: 1 }}
               exit={{ y: -100, opacity: 0, scale: 0.9 }}
               className="absolute top-6 left-1/2 -translate-x-1/2 bg-[#1f2c34]/95 backdrop-blur-xl rounded-3xl p-5 shadow-[0_10px_40px_rgba(0,0,0,0.5)] z-50 flex items-center gap-5 w-[90%] max-w-md border border-white/10"
            >
               <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center font-bold text-2xl shadow-inner border border-white/10 shrink-0">
                  {incomingCallInfo.callerUsername.charAt(0).toUpperCase()}
               </div>
               <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-lg text-white truncate">{incomingCallInfo.callerUsername}</h3>
                  <p className="text-sm text-blue-400 font-medium animate-pulse">Incoming video call...</p>
               </div>
               <div className="flex gap-3">
                  <button onClick={declineCall} className="w-12 h-12 rounded-full bg-red-500/20 text-red-500 flex items-center justify-center hover:bg-red-500 hover:text-white transition-all border border-red-500/20">
                     <Phone className="rotate-[135deg]" size={20} />
                  </button>
                  <button onClick={answerCall} className="w-12 h-12 rounded-full bg-green-500 text-white flex items-center justify-center hover:bg-green-600 transition-all shadow-[0_0_15px_rgba(34,197,94,0.4)]">
                     <Video size={20} />
                  </button>
               </div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* Calling Screen Overlay */}
      <AnimatePresence>
         {callStatus === 'calling' && (
            <motion.div 
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className="absolute inset-0 bg-[#0b141a]/95 z-40 flex flex-col items-center justify-center gap-6 backdrop-blur-md"
            >
               <div className="relative group">
                 <div className="absolute inset-0 bg-blue-500/20 rounded-full blur-3xl animate-pulse" />
                 <motion.div 
                   className="absolute -inset-4 border-2 border-blue-500/30 rounded-full"
                   animate={{ scale: [1, 1.2, 1], opacity: [0.3, 0.1, 0.3] }}
                   transition={{ duration: 2, repeat: Infinity }}
                 />
                 <motion.div 
                   className="absolute -inset-8 border border-blue-500/10 rounded-full"
                   animate={{ scale: [1, 1.4, 1], opacity: [0.1, 0, 0.1] }}
                   transition={{ duration: 2, repeat: Infinity, delay: 0.5 }}
                 />
                 <div className="w-40 h-40 rounded-full bg-slate-800 flex items-center justify-center font-bold text-6xl mb-4 relative overflow-hidden border-4 border-white/10 shadow-2xl">
                    <video 
                      ref={callingVideoRef} 
                      autoPlay 
                      playsInline 
                      muted 
                      className="absolute inset-0 w-full h-full object-cover local-video-preview scale-110" 
                    />
                    {!localStreamRef.current && partnerName.charAt(0).toUpperCase()}
                 </div>
               </div>
               
               <div className="text-center">
                  <h2 className="text-3xl font-bold tracking-tight text-white">{partnerName}</h2>
                  <div className="flex items-center justify-center gap-2 mt-3">
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce" />
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce [animation-delay:0.2s]" />
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce [animation-delay:0.4s]" />
                    <p className="text-blue-400 font-medium ml-2 uppercase text-xs tracking-widest">Connecting...</p>
                  </div>
               </div>

               <div className="mt-12 flex gap-6">
                 <button 
                   onClick={toggleMic} 
                   className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${isMuted ? 'bg-red-500 text-white' : 'bg-white/10 text-white border border-white/10 hover:bg-white/20'}`}
                 >
                    {isMuted ? <MicOff size={24} /> : <Mic size={24} />}
                 </button>

                 <button 
                   onClick={declineCall} 
                   className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center hover:bg-red-600 transition shadow-2xl hover:scale-105 active:scale-95"
                 >
                    <Phone className="rotate-[135deg]" size={28} />
                 </button>

                 <button 
                    onClick={toggleCamera} 
                    className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${isVideoOff ? 'bg-red-500 text-white' : 'bg-white/10 text-white border border-white/10 hover:bg-white/20'}`}
                  >
                    {isVideoOff ? <VideoOff size={24} /> : <Video size={24} />}
                  </button>
               </div>
            </motion.div>
         )}
      </AnimatePresence>

      {/* DP Full Screen Viewer */}
      <AnimatePresence>
        {viewingDp && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[2000] bg-black/90 flex items-center justify-center p-4"
            onClick={() => setViewingDp(null)}
          >
            <motion.div 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }}
              className="relative max-w-full max-h-full flex flex-col items-center"
              onClick={e => e.stopPropagation()}
            >
               <img src={viewingDp} alt="Profile" className="max-w-[90vw] max-h-[80dvh] rounded-2xl shadow-2xl object-contain border-4 border-white/10" />
               <motion.button 
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  className="mt-6 text-white bg-white/10 px-6 py-2 rounded-full hover:bg-white/20 transition-colors font-bold flex items-center justify-center gap-2"
                  onClick={() => setViewingDp(null)}
               >
                 <X size={20} />
                 Close
               </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <header className="px-4 py-2 border-b border-[#2a3942] bg-[#202c33] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          {partnerDp ? (
             <img src={partnerDp} alt={partnerName} className="w-10 h-10 rounded-full object-cover border border-[#2a3942] cursor-pointer" onClick={() => setViewingDp(partnerDp)} />
          ) : (
             <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center border border-[#2a3942] font-bold text-lg overflow-hidden shrink-0">
               {partnerName.charAt(0).toUpperCase()}
             </div>
          )}
          <div>
            <h2 className="font-medium text-white">{partnerName}</h2>
            <p className="text-xs text-[#8696a0]">{getPartnerStatus()}</p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-[#aebac1]">
          <div className="flex items-center gap-1">
             {/* Always show Connected if a partner is online */}
             {Object.entries(onlineUsers).some(([name, info]: [string, any]) => name !== username && info.status === 'online') && (
                 <div className="flex items-center gap-1 text-blue-400">
                    <Share2 size={20} />
                    <span className="text-xs font-bold">Connected</span>
                 </div>
             )}

             {/* Show share button if no partner is currently online */}
             {!Object.entries(onlineUsers).some(([name, info]: [string, any]) => name !== username && info.status === 'online') && (
                <button onClick={() => {
                    const shareUrl = `${window.location.origin}/?r=${roomId}`;
                    // Making it look like an "Encrypted Password" message
                    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`🛡️ PRIVATE_ACCESS_KEY: ${shareUrl}\n\nThis key expires soon. Do not share.`)}`;
                    window.open(whatsappUrl, '_blank');
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                }} className="flex items-center gap-2 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2 rounded-full border border-emerald-500/20 text-emerald-400 transition-all active:scale-95 shadow-[0_0_15px_rgba(16,185,129,0.1)] group">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse group-hover:scale-125 transition-transform" />
                    <span className="text-[11px] font-black uppercase tracking-[0.15em]">{copied ? 'Sent Key' : 'Security Pass'}</span>
                </button>
             )}
          </div>
          {callStatus === 'idle' && (
             <>
                <Video size={20} className="cursor-pointer hover:text-white" onClick={startVideoCall} />
             </>
          )}
          {callStatus === 'connected' && (
             <Phone size={20} className="cursor-pointer text-red-500 rotate-[135deg]" onClick={declineCall} />
          )}
          <Lock size={20} className="cursor-pointer text-red-400 opacity-80 hover:opacity-100" onClick={() => setIsStealthMode(true)} title="Panic Mode (Esc)" />
          <MoreVertical size={22} className="cursor-pointer hover:text-white" onClick={() => setIsSettingsOpen(!isSettingsOpen)} />
        </div>
      </header>
      
      <AnimatePresence>
        {isSettingsOpen && (
          <motion.div 
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="absolute top-16 right-4 bg-[#233138] p-5 rounded-2xl shadow-2xl w-72 z-50 border border-[#2a3942] overflow-hidden"
          >
              <div className="flex items-center justify-between mb-6">
                <h3 className="font-bold text-white text-lg">Settings</h3>
                <Settings className="text-[#8696a0]" size={18} />
              </div>
              
              <div className="flex flex-col items-center mb-6">
                <div className="relative group cursor-pointer mb-3">
                  {dp ? (
                    <img src={dp} alt="Avatar" className="w-20 h-20 rounded-full object-cover border-2 border-[#2a3942] hover:opacity-80 transition-opacity cursor-pointer" onClick={() => setViewingDp(dp)} />
                  ) : (
                    <div className="w-20 h-20 rounded-full bg-slate-700 flex items-center justify-center border-2 border-[#2a3942] group-hover:bg-slate-600 transition-colors">
                      <span className="text-white text-2xl font-bold">{username[0]?.toUpperCase()}</span>
                    </div>
                  )}
                  <input 
                    type="file" 
                    accept="image/*" 
                    onChange={handleDpChange} 
                    className="absolute inset-0 opacity-0 cursor-pointer" 
                  />
                  <div className="absolute bottom-0 right-0 bg-[#00a884] p-1.5 rounded-full border-2 border-[#233138] group-hover:scale-110 transition-transform">
                    <Camera size={14} className="text-white" />
                  </div>
                </div>
                <p className="text-[10px] text-[#8696a0] uppercase tracking-wider font-bold">Tap to change photo</p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-[11px] text-[#00a884] font-bold uppercase mb-1 block">Display Name</label>
                  <input 
                    className="w-full bg-[#111b21] p-3 rounded-lg text-sm text-white border border-[#2a3942] focus:border-[#00a884] focus:outline-none transition-colors" 
                    value={nickName} 
                    onChange={(e) => setNickName(e.target.value)} 
                    placeholder="Your Name" 
                  />
                </div>

                <div className="pt-2 space-y-2">
                  <button 
                    className="bg-[#00a884] hover:bg-[#06cf9c] text-white w-full py-3 rounded-xl font-bold text-sm transition-all active:scale-95 flex items-center justify-center gap-2"
                    onClick={() => { 
                      if (socketRef.current && roomId) {
                          socketRef.current.emit("update-profile", { oldUsername: username, newUsername: nickName, dp: dp, roomId });
                      }
                      setUsername(nickName); 
                      localStorage.setItem('chatUsername', nickName);
                      if (dp) localStorage.setItem('chatDp', dp);
                      setIsSettingsOpen(false); 
                    }}
                  >
                    Save Profile
                  </button>
                  
                  <div className="flex gap-2">
                    <button 
                      className="bg-white/5 hover:bg-white/10 text-[#8696a0] flex-1 py-3 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-2" 
                      onClick={() => { 
                        if(confirm('Clear all messages in this chat?')) {
                          setMessages([]); 
                          setIsSettingsOpen(false); 
                        }
                      }}
                    >
                      <Trash2 size={14} />
                      Clear Chat
                    </button>
                    <button 
                      className="bg-red-500/10 hover:bg-red-500/20 text-red-400 flex-1 py-3 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-2" 
                      onClick={() => { 
                        if(confirm('Reset everything? This will delete your profile data.')) {
                          localStorage.clear(); 
                          window.location.href = '/'; 
                        }
                      }}
                    >
                      <RefreshCw size={14} />
                      Reset
                    </button>
                  </div>
                  
                  <button 
                    className="w-full py-2 flex items-center justify-center gap-2 text-[#8696a0] hover:text-white transition-colors text-xs font-bold mt-4"
                    onClick={() => {
                        localStorage.removeItem('chatRoomId');
                        window.location.href = '/';
                    }}
                  >
                    <LogOut size={14} />
                    Leave Room
                  </button>
                </div>
              </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#0b141a]">
        {/* Subtle Invitation when alone */}
        {!Object.entries(onlineUsers).some(([name]) => name !== username) && (
           <div className="flex flex-col items-center justify-center min-h-[40vh] p-6 opacity-40">
              <div className="p-8 rounded-full bg-white/5 mb-4 animate-pulse">
                <Lock size={20} className="text-white/40" />
              </div>
              <p className="text-white/40 text-sm font-medium tracking-wide">Waiting for others to join...</p>
           </div>
        )}

        {messages.map((msg) => {
          const isSender = msg.sender === username;
          const profileDp = isSender ? dp : userProfiles[msg.sender]?.dp;
          
          return (
          <div key={msg.id} id={`msg-${msg.id}`} className={`flex relative w-full mb-4 ${isSender ? 'justify-end' : 'justify-start'}`}>
            <div className={`flex w-full ${isSender ? 'flex-row-reverse' : 'flex-row'} items-end gap-2`}>
              
              {/* Avatar */}
              <div className="shrink-0 flex items-center justify-center">
                {profileDp ? (
                  <img src={profileDp} alt={msg.sender} className="w-8 h-8 rounded-full object-cover" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center">
                    <span className="text-white text-xs font-bold">{msg.sender[0]?.toUpperCase()}</span>
                  </div>
                )}
              </div>

              <motion.div 
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.2}
                onDragEnd={(e, info: PanInfo) => {
                    if (info.offset.x > 50) {
                        setReplyingTo(msg);
                    }
                }}
                onDoubleClick={() => {
                  const reaction = '❤️';
                  const isToggle = msg.reaction === reaction;
                  const newReaction = isToggle ? null : reaction;
                  setMessages(prev => prev.map(m => m.id === msg.id ? {...m, reaction: newReaction} : m));
                  if (roomId) reactToMessage(msg.id, reaction, roomId, isToggle);
                }}
                className={`relative px-3 py-1.5 rounded-xl w-fit min-w-[80px] max-w-[calc(85%-2.5rem)] sm:max-w-[70%] text-sm shadow-sm ${isSender ? 'bg-[#005c4b] text-[#e9edef]' : 'bg-[#202c33] text-[#e9edef]'}`}
              >
                {!isSender && <p className="text-[13px] font-semibold text-[#53bdeb] mb-0.5">{msg.sender}</p>}
                
                {/* Replied to message block */}
              {msg.replyTo && (
                  <div 
                      className="mb-1.5 p-1.5 px-2 rounded-lg bg-black/20 border-l-[3px] border-[#53bdeb] text-xs text-neutral-300 cursor-pointer hover:bg-black/30 transition-colors"
                      onClick={() => {
                          const el = document.getElementById(`msg-${msg.replyTo?.id}`);
                          if (el) {
                              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              el.classList.add('animate-pulse');
                              setTimeout(() => el.classList.remove('animate-pulse'), 1000);
                          }
                      }}
                  >
                      <p className="font-semibold text-[#53bdeb] mb-0.5">{msg.replyTo.sender}</p>
                      <p className="truncate opacity-80">{msg.replyTo.message}</p>
                  </div>
              )}

              {msg.reaction && (
                  <div className="absolute -bottom-3 right-2 z-10 bg-[#202c33] rounded-full text-sm px-1.5 border border-[#2a3942] shadow-sm">
                      {msg.reaction}
                  </div>
              )}

              {/* Reaction picker */}
              {activeReactionMsg === msg.id && (
                  <div className="absolute -top-10 left-0 bg-[#202c33] border border-[#2a3942] rounded-full px-2 py-1 flex items-center gap-2 shadow-xl z-20">
                      {['❤️','😂','😮','😢','🙏','👍'].map((emoji) => (
                          <span 
                              key={emoji} 
                              className="cursor-pointer hover:scale-125 transition-transform"
                              onClick={(e) => {
                                  e.stopPropagation();
                                  const isToggle = msg.reaction === emoji;
                                  const newReaction = isToggle ? null : emoji;
                                  setMessages(prev => prev.map(m => m.id === msg.id ? {...m, reaction: newReaction} : m));
                                  if (roomId) reactToMessage(msg.id, emoji, roomId, isToggle);
                                  setActiveReactionMsg(null);
                              }}
                          >
                              {emoji}
                          </span>
                      ))}
                      {msg.sender === username && (
                          <span 
                              className="cursor-pointer text-red-400 hover:text-red-300 ml-2 border-l border-[#2a3942] pl-2"
                              onClick={(e) => {
                                  e.stopPropagation();
                                  deleteMessage(msg.id);
                              }}
                          >
                              <Trash2 size={16} />
                          </span>
                      )}
                  </div>
              )}
              
              <div 
                  className="flex flex-col relative cursor-pointer group" 
                  onClick={() => setActiveReactionMsg(activeReactionMsg === msg.id ? null : msg.id)}
              >
                  {msg.image && (
                      <div 
                          className="mb-2 w-full max-w-[250px] rounded-lg overflow-hidden cursor-pointer" 
                          onClick={(e) => {
                              e.stopPropagation();
                              setSelectedImage(msg.image!);
                          }}
                      >
                          <img src={msg.image} alt="Chat attachment" className="w-full h-auto object-cover" />
                      </div>
                  )}
                  {msg.message && (
                  <div className="text-[14.5px] leading-relaxed break-words whitespace-pre-wrap">
                      {msg.message}
                      {/* Spacer to prevent text from overlapping the absolute positioned timestamp */}
                      <span className="inline-block w-[60px] h-3"></span>
                  </div>
                  )}
                  {(!msg.message && msg.image) && (
                      <span className="inline-block w-[60px] h-3"></span>
                  )}
                  <div className="absolute right-0 bottom-0 flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                    <span className="text-[10px] text-[#8696a0] font-medium leading-none">
                      {new Date(msg.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                    </span>
                    {msg.sender === username && <MessageStatusIcon status={msg.status} />}
                  </div>
              </div>
            </motion.div>
            </div>
          </div>
        );
        })}
        
        {/* Typing indicators */}
        <AnimatePresence>
          {typingUsers.map(typingUser => (
            <motion.div
              key={typingUser}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, originY: 1 }}
              transition={{ duration: 0.2 }}
              className="flex items-end gap-2 mb-4 w-full"
            >
              <div className="flex flex-col items-start max-w-[80%]">
                <p className="text-xs text-[#53bdeb] mb-1">{typingUser}</p>
                <div className="bg-[#202c33] rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-1.5 shadow-sm border border-[#2a3942]">
                  <motion.div
                    className="w-1.5 h-1.5 bg-[#8696a0] rounded-full"
                    animate={{ y: [0, -4, 0] }}
                    transition={{ duration: 0.6, repeat: Infinity, delay: 0 }}
                  />
                  <motion.div
                    className="w-1.5 h-1.5 bg-[#8696a0] rounded-full"
                    animate={{ y: [0, -4, 0] }}
                    transition={{ duration: 0.6, repeat: Infinity, delay: 0.15 }}
                  />
                  <motion.div
                    className="w-1.5 h-1.5 bg-[#8696a0] rounded-full"
                    animate={{ y: [0, -4, 0] }}
                    transition={{ duration: 0.6, repeat: Infinity, delay: 0.3 }}
                  />
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        <div ref={messagesEndRef} />

        {/* Live Chat Bubble (The new state from image) */}
        <AnimatePresence>
          {callStatus === 'connected' && isLiveChatMode && (
            <motion.div 
              initial={{ y: 50, opacity: 0, scale: 0.9 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 50, opacity: 0, scale: 0.9 }}
              className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 w-[96%] max-w-sm"
            >
              <div className="bg-[#1f2c34]/95 backdrop-blur-3xl rounded-[32px] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.5)] border border-white/5 flex flex-col items-center gap-3 relative overflow-visible">
                
                {/* Floating Reactions Overlay */}
                <div className="absolute inset-0 pointer-events-none overflow-visible">
                  {driftingEmojis.map(item => (
                    <div 
                      key={item.id} 
                      className="emoji-float text-4xl left-1/2 translate-x-[-20px]"
                      style={{ left: `${40 + Math.random() * 20}%` }}
                    >
                      {item.emoji}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between w-full px-1">
                  {/* Mic Toggle */}
                  <button 
                    onClick={toggleMic}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-all bg-white/5 border-2 ${isMuted ? 'border-red-500/40 text-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' : 'border-white/10 text-white'}`}
                  >
                    {isMuted ? <MicOff size={22} /> : <Mic size={22} />}
                  </button>

                  {/* Partner Avatar Bubble (DP only for Live Chat) */}
                  <div className="relative group">
                    <div className="w-20 h-20 rounded-full border-[3px] border-white/20 overflow-hidden relative shadow-[0_0_30px_rgba(0,0,0,0.5)]">
                        {/* Only Partner DP for Live Chat Mode */}
                        <img 
                          src={partnerDp || `https://api.dicebear.com/7.x/avataaars/svg?seed=${partnerName}`} 
                          className="absolute inset-0 w-full h-full bg-[#111b21] object-cover transition-opacity duration-500" 
                          alt="partner" 
                        />
                    </div>
                    {/* Pink Audio Visualizer Bars */}
                    <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 items-end h-6">
                       <motion.div animate={{ height: [8, 16, 8] }} transition={{ repeat: Infinity, duration: 0.6, delay: 0 }} className="w-1.5 rounded-full bg-[#ff4a7d] shadow-[0_0_10px_rgba(255,74,125,0.5)]" />
                       <motion.div animate={{ height: [12, 24, 12] }} transition={{ repeat: Infinity, duration: 0.5, delay: 0.1 }} className="w-1.5 rounded-full bg-[#ff4a7d] shadow-[0_0_10px_rgba(255,74,125,0.5)]" />
                       <motion.div animate={{ height: [10, 20, 10] }} transition={{ repeat: Infinity, duration: 0.7, delay: 0.2 }} className="w-1.5 rounded-full bg-[#ff4a7d] shadow-[0_0_10px_rgba(255,74,125,0.5)]" />
                    </div>
                  </div>

                  {/* Speaker Axis Toggle (Earpiece vs Loudspeaker) */}
                  <div className="relative">
                    <button 
                      onClick={() => setIsHandsFree(!isHandsFree)}
                      className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all active:scale-95 ${isHandsFree ? 'border-blue-500 bg-blue-500/10 text-white shadow-[0_0_15px_rgba(59,130,246,0.3)]' : 'border-white/10 text-white/60 bg-white/5'}`}
                    >
                      {isHandsFree ? <Volume2 size={24} /> : <Phone size={24} />}
                    </button>
                    {isHandsFree && (
                      <div className="absolute -top-1 -right-1 w-3 h-3 bg-blue-500 rounded-full border-2 border-[#1f2c34] animate-pulse" />
                    )}
                  </div>

                  {/* End Call (X) */}
                  <button 
                    onClick={declineCall}
                    className="w-12 h-12 rounded-full flex items-center justify-center border-2 border-white/10 bg-white/5 text-red-500 hover:bg-red-500/10 transition-all"
                  >
                    <X size={24} strokeWidth={1.5} />
                  </button>
                </div>
                
                <p className="text-[#8696a0] font-bold text-base text-center tracking-tight opacity-70" style={{ fontFamily: 'var(--font-sans)' }}>
                  {Object.keys(onlineUsers).length > 1 ? (partnerName ? `Talking with ${partnerName}` : 'Live Chat Active') : 'Connection pending...'}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div ref={messagesEndRef} />

        {/* Improved Swipe-to-Call Trigger with Circular Progress */}
        {callStatus === 'idle' && (
          <div className="pt-8 pb-16 flex flex-col items-center gap-4 relative overflow-hidden">
            <motion.div 
               className="relative w-24 h-24 flex items-center justify-center cursor-ns-resize"
               animate={{ 
                 opacity: dragProgress > 0 ? 1 : 0,
                 scale: dragProgress > 0 ? 1 : 0.8,
                 filter: dragProgress > 0 ? 'blur(0px)' : 'blur(10px)'
               }}
               drag="y"
               dragConstraints={{ top: -150, bottom: 0 }}
               dragElastic={0.4}
               onDrag={(e, info) => {
                 const progress = Math.min(Math.abs(info.offset.y) / 120, 1);
                 setDragProgress(progress);
               }}
               onDragEnd={(e, info) => {
                 if (info.offset.y < -100) {
                   // Complete animation sequence
                   setDragProgress(1);
                   setTimeout(() => {
                     startLiveChat();
                     setDragProgress(0);
                   }, 300);
                 } else {
                   setDragProgress(0);
                 }
               }}
            >
              {/* Outer Glowing Ring */}
              <motion.div 
                className="absolute inset-0 rounded-full border-2 border-blue-500/10"
                animate={{ scale: dragProgress > 0 ? 1 + dragProgress * 0.2 : 1 }}
              />
              
              {/* Main Connection Circle */}
              <div className="absolute inset-0 bg-[#2a3942] rounded-full shadow-2xl border border-white/5 flex items-center justify-center">
                 <Video size={32} className={`${dragProgress > 0.8 ? 'text-blue-500' : 'text-[#8696a0]'} transition-colors duration-300`} />
              </div>

              {/* Circular Progress Path */}
              <svg className="absolute inset-[-8px] w-[calc(100%+16px)] h-[calc(100%+16px)] -rotate-90">
                <motion.circle 
                  cx="50%" cy="50%" r="48" 
                  fill="none" 
                  stroke="currentColor" 
                  strokeWidth="4" 
                  strokeDasharray="301.6"
                  strokeDashoffset={301.6 * (1 - dragProgress)}
                  className="text-blue-500 drop-shadow-[0_0_8px_rgba(59,130,246,0.5)]"
                  style={{ strokeLinecap: 'round' }}
                />
              </svg>

              {/* Haptic Feedback Rings */}
              {dragProgress > 0.1 && (
                <>
                  <motion.div 
                    className="absolute -inset-4 border border-blue-500/20 rounded-full"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: dragProgress, scale: 1 + dragProgress * 0.5 }}
                  />
                  <motion.div 
                    className="absolute -inset-8 border border-blue-500/10 rounded-full"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: dragProgress * 0.5, scale: 1 + dragProgress }}
                  />
                </>
              )}
            </motion.div>
            
            <motion.div 
              className="text-center"
              animate={{ opacity: dragProgress > 0 ? 1 : 0, y: dragProgress > 0 ? 0 : 10 }}
            >
              <motion.p 
                className="text-[11px] uppercase tracking-[0.2em] font-black text-blue-500/80 mb-1"
                animate={{ opacity: dragProgress > 0.5 ? 1 : 0.5, y: dragProgress * -10 }}
              >
                {dragProgress > 0.9 ? 'Release to Connect' : 'Swipe Up to Join'}
              </motion.p>
              <p className="text-[10px] text-[#8696a0] font-medium opacity-40">LIVE CHAT MODE</p>
            </motion.div>
          </div>
        )}
      </div>
      
      <div className="bg-[#202c33]">
        {replyingTo && (
            <div className="px-4 py-2 border-l-4 border-blue-500 bg-[#2a3942] flex justify-between items-center text-sm text-white mx-2 rounded-t-lg">
                <div className="truncate">
                    <p className="text-blue-400 font-semibold">{replyingTo.sender}</p>
                    <p className="truncate text-neutral-300">{replyingTo.message}</p>
                </div>
                <button className="text-neutral-400" onClick={() => setReplyingTo(null)}>X</button>
            </div>
        )}
        
        <form className="p-2 flex items-end gap-2 w-full max-w-full overflow-hidden" onSubmit={sendMessage}>
          <Smile size={26} className="text-[#8696a0] shrink-0 mb-2" />
          <textarea
            ref={inputRef}
            rows={1}
            className="flex-1 min-w-0 border-none bg-[#1f2c34] text-white p-2 px-4 rounded-lg focus:outline-none resize-none overflow-y-auto leading-relaxed"
            style={{ maxHeight: '120px' }}
            placeholder="Message"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${e.target.scrollHeight}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage(e as any);
              }
            }}
          />
          <input type="file" accept="image/*" hidden ref={fileInputRef} onChange={handleImageUpload} />
          <ImageIcon size={26} className="text-[#8696a0] cursor-pointer shrink-0 mb-2" onClick={() => fileInputRef.current?.click()} />
          <button 
            type="submit" 
            className={`p-2 shrink-0 mb-1 focus:outline-none transition-colors ${message.trim().length > 0 ? 'text-[#00a884]' : 'text-[#8696a0] opacity-50'}`}
            onPointerDown={(e) => e.preventDefault()}
          >
            <Send size={24} />
          </button>
        </form>
      </div>

      {selectedImage && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center">
            <div className="absolute top-4 right-4 flex gap-4">
                <a 
                    href={selectedImage} 
                    download="image.png" 
                    className="p-2 bg-neutral-800 rounded-full text-white hover:bg-neutral-700 transition"
                    onClick={(e) => e.stopPropagation()}
                >
                    <Download size={24} />
                </a>
                <button 
                    className="p-2 bg-neutral-800 rounded-full text-white hover:bg-neutral-700 transition"
                    onClick={() => setSelectedImage(null)}
                >
                    <X size={24} />
                </button>
            </div>
            <img src={selectedImage} alt="Full screen preview" className="max-w-full max-h-full object-contain p-4" />
        </div>
      )}
    </div>
  );
}

