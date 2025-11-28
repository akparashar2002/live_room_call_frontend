import { useEffect, useRef, useState } from "react";

const SIGNALING_URL = "ws://localhost:8080/signal";
const STUN_SERVERS = [
  {
    urls: "stun:stun.l.google.com:19302",
  },
];

function App() {
  const [roomId, setRoomId] = useState("");
  const [joined, setJoined] = useState(false);
  const [isCaller, setIsCaller] = useState(false);
  const wsRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);

  // Create PeerConnection
  const createPeerConnection = () => {
    const pc = new RTCPeerConnection({
      iceServers: STUN_SERVERS,
    });

    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current) {
        wsRef.current.send(
          JSON.stringify({
            type: "ice-candidate",
            candidate: event.candidate,
          })
        );
      }
    };

    pc.ontrack = (event) => {
      if (!remoteStreamRef.current) {
        remoteStreamRef.current = new MediaStream();
      }
      remoteStreamRef.current.addTrack(event.track);
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
    };

    return pc;
  };

  const handleJoinRoom = async () => {
    if (!roomId) {
      alert("Enter room id");
      return;
    }

    const ws = new WebSocket(`${SIGNALING_URL}?roomId=${roomId}`);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log("Connected to signaling server");
      setJoined(true);
      // First one to join will become caller (not perfect but simple)
      setIsCaller(true);
    };

    ws.onmessage = async (message) => {
      const data = JSON.parse(message.data);
      console.log("Signal received:", data);

      if (!pcRef.current) {
        pcRef.current = createPeerConnection();
        // attach local stream if already there
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((track) => {
            pcRef.current.addTrack(track, localStreamRef.current);
          });
        }
      }

      switch (data.type) {
        case "offer":
          setIsCaller(false); // if we got an offer, we are callee
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription(data.offer)
          );
          // ensure local media
          if (!localStreamRef.current) {
            await startLocalStream(false);
          }
          const answer = await pcRef.current.createAnswer();
          await pcRef.current.setLocalDescription(answer);
          wsRef.current.send(
            JSON.stringify({
              type: "answer",
              answer,
            })
          );
          break;

        case "answer":
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription(data.answer)
          );
          break;

        case "ice-candidate":
          try {
            await pcRef.current.addIceCandidate(data.candidate);
          } catch (err) {
            console.error("Error adding received ice candidate", err);
          }
          break;

        default:
          console.log("Unknown message type:", data.type);
      }
    };

    ws.onclose = () => {
      console.log("WebSocket closed");
      cleanup();
    };

    ws.onerror = (err) => {
      console.error("WebSocket error", err);
    };
  };

  const startLocalStream = async (alsoCall = true) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      if (!pcRef.current) {
        pcRef.current = createPeerConnection();
      }

      stream.getTracks().forEach((track) => {
        pcRef.current.addTrack(track, stream);
      });

      if (alsoCall && isCaller && wsRef.current) {
        const offer = await pcRef.current.createOffer();
        await pcRef.current.setLocalDescription(offer);
        wsRef.current.send(
          JSON.stringify({
            type: "offer",
            offer,
          })
        );
      }
    } catch (err) {
      console.error("Error accessing media devices", err);
      alert("Could not access camera/microphone");
    }
  };

  const handleStartCall = async () => {
    if (!joined) {
      alert("Join a room first");
      return;
    }
    await startLocalStream(true);
  };

  const handleLeave = () => {
    if (wsRef.current) {
      wsRef.current.close();
    }
    cleanup();
    setJoined(false);
    setIsCaller(false);
  };

  const cleanup = () => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
  };

  useEffect(() => {
    return () => {
      // component unmount cleanup
      if (wsRef.current) wsRef.current.close();
      cleanup();
    };
  }, []);

  return (
    <div className="app-container">
      <h1>WebRTC 1:1 Video Call</h1>

      <div className="room-form">
        <input
          type="text"
          placeholder="Enter room id (e.g., room123)"
          value={roomId}
          onChange={(e) => setRoomId(e.target.value)}
          disabled={joined}
        />
        {!joined ? (
          <button onClick={handleJoinRoom}>Join Room</button>
        ) : (
          <button onClick={handleLeave}>Leave</button>
        )}
      </div>

      <div className="controls">
        <button onClick={handleStartCall} disabled={!joined}>
          Start Call
        </button>
      </div>

      <div className="videos">
        <div>
          <h3>My Video</h3>
          <video ref={localVideoRef} autoPlay playsInline muted />
        </div>
        <div>
          <h3>Remote Video</h3>
          <video ref={remoteVideoRef} autoPlay playsInline />
        </div>
      </div>
    </div>
  );
}

export default App;
