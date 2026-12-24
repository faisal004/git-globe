"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildCity, GROUND_Y } from "@/lib/city";
import { formatDay } from "@/lib/stats";
import type { YearData } from "@/lib/types";
import { createAudio } from "@/lib/audio";
import { yearFacts } from "@/lib/facts";
import { newStage, SPAWN, type Stage } from "@/lib/stage";
import type { Hud } from "./inside";
import { Stick } from "./stick";
import { UsernameForm } from "./username-form";

const Scene = dynamic(() => import("./scene"), { ssr: false });
const number = (value: number) => value.toLocaleString("en-US");
const plural = (value: number, word: string) => `${number(value)} ${word}${value === 1 ? "" : "s"}`;

export function Globe({ data }: { data: YearData }) {
  const city = useMemo(() => buildCity(data), [data]);
  const plate = useMemo<[string, string]>(
    () => data.sample
      ? ["Your name here", `A year on GitHub, ${data.year}`]
      : [`@${data.login}`, `${plural(data.total, "contribution")} in ${data.year}`],
    [data],
  );
  const facts = useMemo(() => yearFacts(data), [data]);
  const [audio] = useState(createAudio);
  const stage = useRef<Stage>(newStage());
  const [mode, setMode] = useState<Stage["mode"]>("outside");
  const [hud, setHud] = useState<Hud>({ near: null, canRide: false, lift: null, roof: false, chute: null });
  const [found, setFound] = useState<number[]>([]);
  const [fact, setFact] = useState<number | null>(null);
  const [moved, setMoved] = useState(false);
  const [sound, setSound] = useState(true);
  const [fonts, setFonts] = useState(false);
  const [ready, setReady] = useState(false);
  const [built, setBuilt] = useState(false);
  const [day, setDay] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  // The name plate and shop signs are drawn on canvases, so their fonts have to be there first.
  useEffect(() => {
    Promise.all([
      document.fonts.load('400 20px Caprasimo'),
      document.fonts.load('600 20px Figtree'),
    ]).finally(() => setFonts(true));
  }, []);
  useEffect(() => () => audio.close(), [audio]);

  const finish = useCallback(() => {
    stage.current.t = 1;
    stage.current.playing = false;
    setBuilt(true);
  }, []);

  const onReady = useCallback(() => {
    setReady(true);
    if (data.sample || matchMedia("(prefers-reduced-motion: reduce)").matches) finish();
    else stage.current.playing = true;
  }, [data.sample, finish]);

  const shake = useCallback(() => {
    stage.current.shake = 1.25;
    audio.tune();
  }, [audio]);

  const enter = useCallback(() => {
    const s = stage.current;
    Object.assign(s.player, { x: SPAWN.x, z: SPAWN.z, y: GROUND_Y + 0.008, vy: 0, face: Math.PI, speed: 0, tumble: 0 });
    Object.assign(s.look, { yaw: 0, pitch: 0.26 });
    s.keys.clear();
    s.jump = s.useLift = s.launch = s.deploy = s.parachute = s.canRide = false;
    s.flight.x = s.flight.z = 0;
    s.mode = "walk";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) s.blend = 0.97;
    setSelected(null);
    setMode("walk");
    // Let go of the button, so the space bar jumps instead of pressing it again.
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);

  const leave = useCallback(() => {
    stage.current.mode = "outside";
    stage.current.keys.clear();
    stage.current.stick = { x: 0, y: 0 };
    setMode("outside");
    setFact(null);
  }, []);

  const ride = useCallback(() => {
    const s = stage.current;
    if (s.mode === "walk") {
      if (!s.canRide) return;
      s.mode = "ride";
      s.parachute = false;
      s.flight.x = s.flight.z = 0;
      Object.assign(s.look, { yaw: 0.42, pitch: 0.34 });
      audio.whistle();
    } else if (s.mode === "ride") {
      // Step off on the city side of the track.
      const angle = Math.atan2(s.player.z, s.player.x);
      Object.assign(s.player, { x: Math.cos(angle) * 3.86, z: Math.sin(angle) * 3.86 });
      Object.assign(s.look, { yaw: Math.PI / 2 - angle, pitch: 0.26 });
      s.mode = "walk";
    }
    setMode(s.mode);
  }, [audio]);

  const find = useCallback((index: number) => {
    setFound((before) => {
      if (before.includes(index)) return before;
      return [...before, index];
    });
    setFact(index);
  }, []);
  useEffect(() => {
    if (found.length === 0) return;
    audio.gift(found.length);
    if (found.length === facts.length) {
      stage.current.party = 0;
      audio.tune();
    }
  }, [audio, facts.length, found.length]);
  useEffect(() => {
    if (fact === null) return;
    const timer = setTimeout(() => setFact(null), 7000);
    return () => clearTimeout(timer);
  }, [fact]);

  useEffect(() => {
    const MOVES = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];
    const down = (event: KeyboardEvent) => {
      const s = stage.current;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input") || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") {
        if (s.mode === "outside") setSelected(null);
        else leave();
      }
      if (s.mode !== "outside" && MOVES.includes(event.code)) {
        event.preventDefault();
        s.keys.add(event.code);
        if (!event.code.startsWith("Shift")) setMoved(true);
      }
      if (s.mode !== "outside" && !event.repeat) {
        if (event.code === "KeyE") ride();
        if (event.code === "KeyQ") shake();
        if (s.mode === "walk") {
          if (event.code === "KeyR") s.useLift = true;
          if (event.code === "KeyJ") s.launch = true;
          if (event.code === "KeyP") s.deploy = true;
        }
      }
      if (event.key === " " && !target?.closest("button, summary, a")) {
        event.preventDefault();
        if (s.mode === "outside") shake();
        else if (!event.repeat) s.jump = true;
      }
    };
    const up = (event: KeyboardEvent) => stage.current.keys.delete(event.code);
    const blur = () => stage.current.keys.clear();
    // On a phone that shares its motion sensor, really shake it.
    const motion = (event: DeviceMotionEvent) => {
      const a = event.acceleration;
      if (a && Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) > 16) shake();
    };
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", blur);
    addEventListener("devicemotion", motion);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", blur);
      removeEventListener("devicemotion", motion);
    };
  }, [leave, ride, shake]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 2500);
    return () => clearTimeout(timer);
  }, [message]);

  const replay = () => {
    Object.assign(stage.current, { t: 0, playing: true, held: false, shake: 0, party: null });
    setFound([]);
    setSelected(null);
    setBuilt(false);
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setMessage("Link copied");
    } catch {
      setMessage("Couldn't copy. Use the address bar.");
    }
  };
  const save = () => {
    const url = stage.current.capture?.();
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = `${data.login}-${data.year}-globe.png`;
    link.click();
    setMessage("Picture saved");
  };

  const soFar = useMemo(() => {
    let sum = 0;
    return data.days.map((d) => (sum += d.count));
  }, [data]);
  const inside = mode !== "outside";
  const picked = city.buildings.find((building) => building.id === (inside ? hud.near : selected));
  const repos = data.repos.length;

  return (
    <main className="stage" data-ready={ready} data-inside={inside}>
      {fonts && (
        <Scene
          city={city}
          plate={plate}
          stage={stage}
          selected={selected}
          onSelect={setSelected}
          onDay={setDay}
          onBuilt={finish}
          onReady={onReady}
          audio={audio}
          gifts={facts.length}
          found={found}
          onFind={find}
          onHud={setHud}
        />
      )}

      {!inside && <Link className="home" href="/">Git Globe</Link>}
      {inside ? (
        <div className="hud">
          <div className="top">
            <button className="button" onClick={leave}>Leave the globe</button>
            <div className="actions">
              <button className="button" onClick={shake}>Shake it</button>
              <button className="button" aria-pressed={sound} onClick={() => { audio.setOn(!sound); setSound(!sound); }}>
                {sound ? "Sound on" : "Sound off"}
              </button>
            </div>
          </div>
          {facts.length > 0 && (
            <p className="gifts" aria-label={`${found.length} of ${facts.length} gifts found`}>
              {facts.map((_, i) => <i key={i} data-found={i < found.length} />)}
              <span>{found.length === facts.length ? "The whole year, unwrapped" : `${found.length} of ${facts.length} gifts`}</span>
            </p>
          )}
          <div role="status" className="reveal">
            {fact !== null && <div key={fact}><b>{facts[fact].title}</b>{facts[fact].text}</div>}
          </div>
          <div className="bottom">
            <Stick stage={stage} onMove={() => setMoved(true)} />
            <div className="prompt">
              {hud.canRide && <button className="button main" onClick={ride}>{mode === "ride" ? "Hop off" : "Hop on the train"}<kbd>E</kbd></button>}
              {hud.chute === "ready" && (
                <button className="button main" onClick={() => { stage.current.deploy = true; }}>Open parachute<kbd>P</kbd></button>
              )}
              {hud.chute === "open" && <p className="keys flight">Parachute open · Steer to land</p>}
              {hud.roof && (
                <div className="actions roof-actions">
                  <button className="button main" onClick={() => { stage.current.launch = true; }}>Jump off<kbd>J</kbd></button>
                  <button className="button" onClick={() => { stage.current.useLift = true; }}>Street level<kbd>R</kbd></button>
                </div>
              )}
              {hud.lift && (
                <button className="button main" onClick={() => { stage.current.useLift = true; }}>Take rooftop lift<kbd>R</kbd></button>
              )}
              {!moved && mode === "walk" && (
                <p className="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk <kbd>Space</kbd> jump <kbd>Shift</kbd> run. Drag to look around.</p>
              )}
              {mode === "walk" && !hud.lift && !hud.roof && !hud.chute && !hud.canRide && (
                <p className="keys lift-hint">Look for the lit entrances to reach a rooftop.</p>
              )}
            </div>
            <button className="button jump" onClick={() => { stage.current.jump = true; }}>Jump</button>
          </div>
        </div>
      ) : data.sample ? (
        <div className="panel arrive">
          <h1>Walk through your year on GitHub</h1>
          <p className="lead">Every repo becomes a building in a snow globe. Every commit makes it taller. Then you step inside.</p>
          <UsernameForm label="Whose year?" />
          <p className="note">
            Or <button className="link" onClick={enter}>step into this made-up city</button> and look around.
          </p>
        </div>
      ) : (
        <>
          {!built ? (
            <div className="panel" aria-live="off">
              <p className="month">{data.days[day] ? monthOf(data.days[day].date) : data.year}</p>
              <p className="counter">{number(soFar[day] ?? 0)}</p>
              <p className="lead">contributions by @{data.login}</p>
              <div className="actions"><button className="button" onClick={finish}>Skip to the end</button></div>
            </div>
          ) : (
            <div className="panel arrive">
              <h1 className={data.login.length > 11 ? "long" : undefined}>{data.login}’s {data.year}</h1>
              <Summary data={data} repos={repos} />
              <div className="actions">
                <button className="button main" onClick={enter}>Step inside</button>
                <button className="button" onClick={shake}>Shake it</button>
                <button className="button" onClick={share}>Copy link</button>
                <button className="button" onClick={save}>Save picture</button>
                <button className="button" onClick={replay}>Replay</button>
              </div>
              <Legend data={data} hidden={city.hiddenRepos} />
              <UsernameForm label="Make one for a friend" action="Make it" />
            </div>
          )}
        </>
      )}

      {!inside && <p className="credit">Built by <a href="https://faisalhusa.in" target="_blank" rel="noopener">Faisal Husain</a></p>}

      <div role="status">
        {(message || picked) && (
          <div className="tag">
            {message ? <b>{message}</b> : picked && (
              <>
                <b>{picked.name}</b>
                {picked.id === "streak" && data.streak && `${formatDay(data.streak.start)} to ${formatDay(data.streak.end)}, without a day off.`}
                {picked.style === "frosted" && `Part of ${plural(data.privateCount, "private contribution")}.`}
                {picked.commits > 0 && picked.style !== "frosted" && [
                  plural(picked.commits, "commit"), picked.language, picked.stars > 0 && plural(picked.stars, "star"),
                ].filter(Boolean).join(", ")}
                {picked.url?.startsWith("https://github.com/") && <> <a href={picked.url} target="_blank" rel="noreferrer">Open repo</a></>}
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

const monthOf = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

function Summary({ data, repos }: { data: YearData; repos: number }) {
  if (data.total === 0) return <p className="lead">A quiet year in public. Just snow, for now.</p>;
  const { streak, busiest } = data;
  // We read at most 100 repos with a token and 12 without.
  const capped = repos >= (data.pullRequests === null ? 12 : 100);
  return (
    <p className="lead">
      <strong>{plural(data.total, "contribution")}</strong>
      {repos > 0 && <> across <strong>{repos}{capped && "+"} public {repos === 1 ? "repo" : "repos"}</strong></>}.
      {streak && streak.length > 1 && <> Longest streak: <strong>{streak.length} days</strong>, ending {formatDay(streak.end)}.</>}
      {busiest && <> Biggest day: <strong>{formatDay(busiest.date)}</strong>, with {number(busiest.count)}.</>}
    </p>
  );
}

function Legend({ data, hidden }: { data: YearData; hidden: number }) {
  return (
    <details>
      <summary>How to read the city</summary>
      <dl>
        <dt>Building</dt><dd>A repo. Taller means more commits. Click one to see its name.</dd>
        <dt>Shape, colour</dt><dd>Its main language.</dd>
        <dt>Gold stars</dt><dd>GitHub stars, one for each extra digit.</dd>
        <dt>Gifts</dt><dd>Facts about the year. Step inside to find them.</dd>
        {data.streak && <><dt>Clock tower</dt><dd>The longest streak. The clock shows your own time.</dd></>}
        <dt>Trees</dt><dd>One for each active week.</dd>
        <dt>Train</dt><dd>{data.pullRequests ? `${plural(data.pullRequests, "pull request")}. More means more carriages.` : "Pull requests add carriages."}</dd>
        {!!data.reviews && <><dt>Street lamps</dt><dd>{plural(data.reviews, "code review")} added extra ones.</dd></>}
        {data.privateCount > 0 && <><dt>Ice blocks</dt><dd>Private work, never named.</dd></>}
        {hidden > 0 && <><dt>Not shown</dt><dd>{plural(hidden, "smaller repo")} didn’t fit.</dd></>}
      </dl>
    </details>
  );
}
