// Video and voice between the people in a room, browser to browser. The
// server only passes the handshake along; faces and voices never touch it.
// Camera and microphone start off and stay off until their buttons are
// pressed.

interface Peer {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  stream: MediaStream;
  el: HTMLVideoElement;
  box: HTMLDivElement;
  name: string;
  senders: RTCRtpSender[];
}

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] };

export class Media {
  cam = false;
  mic = false;
  private local = new MediaStream();
  private peers = new Map<string, Peer>();
  private selfBox: HTMLDivElement | null = null;
  private faces = document.getElementById("faces")!;
  onChange: () => void = () => {};

  constructor(private myId: () => string, private signal: (to: string, data: Signal) => void) {}

  /** The video element showing a player's camera, if it is on and playing. */
  videoOf(id: string): HTMLVideoElement | null {
    const p = this.peers.get(id);
    if (!p) return null;
    const track = p.stream.getVideoTracks()[0];
    return track && track.readyState === "live" && !track.muted ? p.el : null;
  }

  private peer(id: string, name: string): Peer {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection(ICE);
    const stream = new MediaStream();
    const box = document.createElement("div");
    box.className = "face voice";
    box.hidden = true;
    const el = document.createElement("video");
    el.autoplay = true;
    el.playsInline = true;
    el.srcObject = stream;
    const label = document.createElement("span");
    label.textContent = name;
    box.append(el, label);
    this.faces.appendChild(box);
    p = { pc, polite: this.myId() > id, makingOffer: false, ignoreOffer: false, stream, el, box, name, senders: [] };
    this.peers.set(id, p);
    const peer = p;

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        this.signal(id, { description: pc.localDescription!.toJSON() });
      } catch {
        /* the next negotiation will try again */
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = (e) => e.candidate && this.signal(id, { candidate: e.candidate.toJSON() });
    pc.ontrack = (e) => {
      stream.addTrack(e.track);
      const refresh = () => {
        const video = stream.getVideoTracks().some((t) => t.readyState === "live" && !t.muted);
        const any = stream.getTracks().some((t) => t.readyState === "live" && !t.muted);
        box.hidden = !any;
        box.classList.toggle("voice", !video);
        el.style.display = video ? "" : "none";
        void el.play().catch(() => {});
        this.onChange();
      };
      e.track.onunmute = refresh;
      e.track.onmute = refresh;
      e.track.onended = () => {
        stream.removeTrack(e.track);
        refresh();
      };
      refresh();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") pc.restartIce();
    };
    for (const t of this.local.getTracks()) peer.senders.push(pc.addTrack(t, this.local));
    return p;
  }

  /** Who is here now: call whenever people come or go. */
  setPeople(people: Array<{ id: string; name: string }>): void {
    const here = new Set(people.map((p) => p.id));
    for (const [id, p] of this.peers) {
      if (here.has(id)) continue;
      p.pc.close();
      p.box.remove();
      this.peers.delete(id);
    }
    // Whoever has something to send starts the call; the other side answers.
    if (this.local.getTracks().length) for (const p of people) this.peer(p.id, p.name);
    for (const p of people) {
      const peer = this.peers.get(p.id);
      if (peer) peer.box.querySelector("span")!.textContent = p.name;
    }
    this.onChange();
  }

  async onSignal(from: string, name: string, data: Signal): Promise<void> {
    const p = this.peer(from, name);
    const pc = p.pc;
    try {
      if (data.description) {
        const collision = data.description.type === "offer" && (p.makingOffer || pc.signalingState !== "stable");
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") {
          await pc.setLocalDescription();
          this.signal(from, { description: pc.localDescription!.toJSON() });
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate);
        } catch (e) {
          if (!p.ignoreOffer) throw e;
        }
      }
    } catch {
      /* a broken handshake is retried by the next negotiation */
    }
  }

  private async setTrack(kind: "video" | "audio", on: boolean): Promise<boolean> {
    const existing = this.local.getTracks().find((t) => t.kind === kind);
    if (!on) {
      if (existing) {
        existing.stop();
        this.local.removeTrack(existing);
        for (const p of this.peers.values()) {
          for (const s of p.senders) if (s.track === existing) p.pc.removeTrack(s);
          p.senders = p.senders.filter((s) => s.track !== existing && s.track !== null);
        }
      }
      return false;
    }
    if (existing) return true;
    let got: MediaStream;
    try {
      got = await navigator.mediaDevices.getUserMedia(
        kind === "video"
          ? { video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 }, facingMode: "user" } }
          : { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } },
      );
    } catch {
      return false; // no camera, or the person said no
    }
    const track = got.getTracks()[0]!;
    this.local.addTrack(track);
    for (const p of this.peers.values()) p.senders.push(p.pc.addTrack(track, this.local));
    return true;
  }

  async toggle(kind: "cam" | "mic", people: Array<{ id: string; name: string }>): Promise<void> {
    if (kind === "cam") this.cam = await this.setTrack("video", !this.cam);
    else this.mic = await this.setTrack("audio", !this.mic);
    this.setPeople(people);
    this.showSelf();
    this.onChange();
  }

  private showSelf(): void {
    if (!this.cam) {
      this.selfBox?.remove();
      this.selfBox = null;
      return;
    }
    if (this.selfBox) return;
    const box = document.createElement("div");
    box.className = "face me";
    const el = document.createElement("video");
    el.autoplay = true;
    el.muted = true;
    el.playsInline = true;
    el.srcObject = this.local;
    box.append(el, Object.assign(document.createElement("span"), { textContent: "You" }));
    this.faces.prepend(box);
    this.selfBox = box;
  }

  /** Voices fade with distance, so walking away is how you leave a conversation. */
  setDistance(id: string, d: number): void {
    const p = this.peers.get(id);
    if (!p) return;
    const v = d < 14 ? 1 : d > 70 ? 0.12 : 1 - ((d - 14) / 56) * 0.88;
    if (Math.abs(p.el.volume - v) > 0.03) p.el.volume = v;
  }

  stop(): void {
    for (const t of this.local.getTracks()) t.stop();
    for (const p of this.peers.values()) {
      p.pc.close();
      p.box.remove();
    }
    this.peers.clear();
    this.selfBox?.remove();
    this.selfBox = null;
    this.cam = this.mic = false;
  }
}
