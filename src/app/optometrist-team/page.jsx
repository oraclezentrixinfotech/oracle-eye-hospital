"use client";

import Link from "next/link";
import { OPTOMETRISTS } from "@/lib/content";

export default function Page() {
  return (
    <>
      <div
        className="dz-bnr-inr style-1 dz-bnr-inr-sm"
        style={{ backgroundImage: "url(/Assets/img/inner-bg.jpg)" }}
      >
        <div className="container">
          <div className="dz-bnr-inr-entry d-table-cell">
            <h1>Optometrist Team</h1>
          </div>
        </div>
      </div>

      <section className="content-inner bg-light gradient-bottom-light">
        <div className="container">
          <div className="row">
            {OPTOMETRISTS.map((member, index) => (
              <div
                className="col-xl-3 col-sm-6 m-b30"
                data-aos="fade-up"
                data-aos-delay={index * 50}
                key={member.slug}
              >
                <div className="dz-team style-1 box-hover active">
                  <div className="dz-media">
                    <img src={member.photo} alt={member.name} />
                  </div>
                  <div className="dz-content">
                    <div className="team-social">
                      <Link
                        className="plus-btn"
                        href={`/${member.slug}`}
                        aria-label={`View ${member.name}'s profile`}
                      >
                        <i className="icon feather icon-plus" aria-hidden="true" />
                      </Link>
                    </div>
                    <h2 className="dz-name">
                      <Link href={`/${member.slug}`}>{member.name}</Link>
                    </h2>
                    <span className="dz-position">{member.qualification}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
