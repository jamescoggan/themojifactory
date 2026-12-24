const $ = (selector) => document.querySelector(selector);
const words = {
  en: { playFilm: "Play background film", pauseFilm: "Pause background film", captions: "Captions", loading: "Loading", failed: "Could not play. Try again", pause: "Pause", again: "Play it again", play: "Play the chorus" },
  es: { playFilm: "Reproducir vídeo de fondo", pauseFilm: "Pausar vídeo de fondo", captions: "Subtítulos", loading: "Cargando", failed: "No se pudo reproducir. Inténtalo de nuevo", pause: "Pausar", again: "Escuchar otra vez", play: "Escuchar el estribillo" },
  pt: { playFilm: "Reproduzir vídeo de fundo", pauseFilm: "Pausar vídeo de fundo", captions: "Legendas", loading: "Carregando", failed: "Não foi possível reproduzir. Tente de novo", pause: "Pausar", again: "Ouvir de novo", play: "Ouvir o refrão" },
}[document.documentElement.lang.slice(0, 2)];
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Hero film. It stays on its still for people who ask for less motion.
{
  const film = $("#hero-film");
  const toggle = $("#hero-toggle");
  const label = () => (toggle.textContent = film.paused ? words.playFilm : words.pauseFilm);
  film.addEventListener("play", label);
  film.addEventListener("pause", label);
  toggle.addEventListener("click", () => (film.paused ? film.play() : film.pause()));
  toggle.hidden = false;
  label();
  if (!lessMotion) film.play().catch(() => {});
}

// Films. A silent preview on hover, and the scene with sound in the viewer.
{
  const viewer = $("#viewer");
  const player = viewer.querySelector("video");

  for (const card of document.querySelectorAll(".film")) {
    card.addEventListener("click", (event) => {
      event.preventDefault();
      const { lang, title } = card.dataset;
      player.replaceChildren();
      player.src = card.href;
      if (lang) {
        const track = document.createElement("track");
        Object.assign(track, { kind: "captions", srclang: lang, label: words.captions });
        track.src = card.href.replace(".mp4", ".vtt");
        player.append(track);
        track.track.mode = "showing";
      }
      $("#viewer-title").textContent = title ?? card.querySelector("h3").textContent;
      viewer.showModal();
      player.play().catch(() => {});
    });

    if (lessMotion) continue;
    const still = card.querySelector(".still");
    if (!still) continue;
    card.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      const preview = document.createElement("video");
      const start = card.dataset.preview ?? 0;
      Object.assign(preview, { muted: true, loop: true, playsInline: true, src: `${card.href}#t=${start}` });
      preview.addEventListener("playing", () => still.append(preview), { once: true });
      preview.play().catch(() => {});
      card.addEventListener("pointerleave", () => {
        preview.remove();
        preview.removeAttribute("src");
        preview.load();
      }, { once: true });
    });
  }

  // Tall films get a tall screen.
  player.addEventListener("loadedmetadata", () => {
    viewer.classList.toggle("tall", player.videoHeight > player.videoWidth);
  });
  viewer.querySelector("button").addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", (event) => event.target === viewer && viewer.close());
  viewer.addEventListener("close", () => {
    player.removeAttribute("src");
    player.load();
  });
}

// One picture, three songs. All three run together and only the chosen one is heard.
{
  const box = $(".player");
  const film = $("#chorus");
  const playButton = $("#chorus-play");
  const lyric = $("#lyric");
  const voices = [...document.querySelectorAll(".voices button")];
  let lang = voices.find((voice) => voice.getAttribute("aria-pressed") === "true").dataset.lang;
  let context, songs;
  let sources = [];

  for (const wave of document.querySelectorAll(".wave")) {
    for (const peak of wave.dataset.peaks.split(" ")) {
      const bar = document.createElement("i");
      bar.style.height = `${Math.max(6, peak)}%`;
      wave.append(bar);
    }
  }

  const loadSongs = () =>
    Promise.all(voices.map(async ({ dataset }) => {
      const response = await fetch(`/media/chorus.${dataset.lang}.m4a`);
      if (!response.ok) throw new Error(`Song not found: ${dataset.lang}`);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      const gain = context.createGain();
      gain.gain.value = dataset.lang === lang ? 1 : 0;
      gain.connect(context.destination);
      return { lang: dataset.lang, buffer, gain };
    }));

  const stopSound = () => {
    for (const source of sources) source.stop();
    sources = [];
  };
  const startSound = async () => {
    const ready = await songs;
    stopSound();
    if (film.paused) return;
    sources = ready.map(({ buffer, gain }) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.start(0, film.currentTime);
      return source;
    });
  };

  const play = async () => {
    if (!context) {
      // Lets iPhones play the song when the ring switch is on silent.
      if (navigator.audioSession) navigator.audioSession.type = "playback";
      context = new AudioContext();
    }
    context.resume();
    songs ??= loadSongs();
    playButton.firstChild.textContent = words.loading;
    try {
      await songs;
      await film.play();
    } catch {
      songs = undefined;
      playButton.firstChild.textContent = words.failed;
    }
  };

  const showLyric = () => {
    const track = [...film.textTracks].find(({ language }) => language === lang);
    const cue = track?.activeCues?.[0];
    if (cue) lyric.textContent = cue.text;
    lyric.lang = lang;
  };
  const draw = () => {
    const done = film.currentTime / film.duration || 0;
    for (const wave of document.querySelectorAll(".wave")) {
      [...wave.children].forEach((bar, i, all) => bar.classList.toggle("on", i < done * all.length));
    }
    if (!film.paused) requestAnimationFrame(draw);
  };

  for (const track of film.textTracks) {
    track.mode = "hidden";
    track.addEventListener("cuechange", showLyric);
  }
  film.addEventListener("playing", () => {
    box.classList.add("playing");
    playButton.firstChild.textContent = words.pause;
    startSound();
    draw();
  });
  film.addEventListener("waiting", stopSound);
  film.addEventListener("pause", () => {
    stopSound();
    box.classList.remove("playing");
    playButton.firstChild.textContent = film.ended ? words.again : words.play;
  });
  playButton.addEventListener("click", () => (film.paused ? play() : film.pause()));

  for (const voice of voices) {
    voice.addEventListener("click", async () => {
      lang = voice.dataset.lang;
      for (const other of voices) other.setAttribute("aria-pressed", other === voice);
      showLyric();
      if (film.paused) await play();
      for (const song of (await songs) ?? []) {
        song.gain.gain.setTargetAtTime(song.lang === lang ? 1 : 0, context.currentTime, 0.03);
      }
    });
  }
}

// First edition against new edition.
{
  const compare = $("#compare");
  compare.querySelector("input").addEventListener("input", (event) => {
    compare.style.setProperty("--x", `${event.target.value}%`);
  });
}
