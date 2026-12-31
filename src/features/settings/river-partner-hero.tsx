import type React from "react";
import { RiverIcon, type RiverIconName } from "@/components/common/river-icon";
import styles from "./river-partner-hero.module.css";

type CSSVars = React.CSSProperties & Record<string, string | number>;

export function RiverPartnerHero({
  name = "",
  count = 0,
  enabled = false,
  plain = false,
}: {
  name?: string;
  count?: number;
  enabled?: boolean;
  /** Gradient card + people only: no floating icons and no location pill. */
  plain?: boolean;
}) {
  const icons: { name: RiverIconName; pos: string | undefined; anim: string | undefined; delay: string; plain?: boolean }[] = [
    { name: "pole", pos: styles.a, anim: styles.animA, delay: "-0.4s", plain: true },
    { name: "services", pos: styles.b, anim: styles.animB, delay: "-1.8s" },
    { name: "payments", pos: styles.c, anim: styles.animC, delay: "-3.1s" },
    { name: "home", pos: styles.d, anim: styles.animD, delay: "-1.1s" },
    { name: "location", pos: styles.e, anim: styles.animE, delay: "-2.6s", plain: true },
    { name: "chair", pos: styles.f, anim: styles.animF, delay: "-4s" },
  ];
  return (
    <section
      className={plain ? styles.heroPlain : styles.hero}
      aria-label={plain ? "A barber and a customer using a tablet and phone" : "River Mobile App and your barbershop locations"}
    >
      <div className={styles.halo} aria-hidden />
      <div className={styles.ring} aria-hidden />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/river-partner-people.webp" alt="A barber and a customer using a tablet and phone" width={1355} height={1281} className={styles.people} draggable={false} />
      {plain ? null : (
        <>
          <div className={styles.chip + " " + styles.main}>
            <RiverIcon name="home" size={28} />
            <b className="max-w-[150px]">{name}</b>
          </div>
          <div className={styles.chip + " " + styles.status}>
            <RiverIcon name="location" size={28} />
            <b>{count} {count === 1 ? "location" : "locations"}</b>
            <span className="inline-flex items-center gap-1.5 font-medium text-[#57534E]">
              <span className={styles.dot + (enabled ? " " + styles.dotOn : "")} aria-hidden />
              {enabled ? "Connected" : "Ready to connect"}
            </span>
          </div>
          <div aria-hidden className="contents">
            {icons.map((ic) => (
              <div key={ic.name} className={styles.decor + " " + ic.pos}>
                <div className={styles.badge + " " + ic.anim + (ic.plain ? " " + styles.plain : "")}
                  style={{ "--delay": ic.delay } as CSSVars}>
                  <RiverIcon name={ic.name} size={76} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
