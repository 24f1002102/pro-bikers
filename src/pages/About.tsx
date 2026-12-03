import PageShell from "@/components/PageShell";
import RideStory from "@/components/about/ride/RideStory";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * The About page is one continuous scroll-driven ride (src/components/about/ride): every section of the page
 * (journey, impact, timeline, leaders, achievements, customers, team) plays out along the route, ending at the
 * Pro-Bikers store. Header deep links (#journey, #stats, #timeline, #owner, #achievements, #customers, #team)
 * land on their beat.
 */
const About = () => {
  const location = useLocation();
  useEffect(() => {
    if (location.hash) {
      const element = document.querySelector(location.hash);
      if (element) {
        const id = setTimeout(() => element.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
        return () => clearTimeout(id);
      }
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [location.hash, location.pathname]);

  return (
    <PageShell>
      <RideStory />
    </PageShell>
  );
};

export default About;
