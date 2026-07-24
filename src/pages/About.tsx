import balajiStoreVintage from "@/assets/about/balaji_store_vintage.jpg";
import balajiInsideStore from "@/assets/about/balaji_inside_store.jpg";
import sureshEcrArticle from "@/assets/about/suresh_ecr_article.jpg";
import sureshAwards from "@/assets/about/suresh_awards.jpg";
import probikersTeamModern from "@/assets/about/probikers_team_modern.jpg";
import PageShell from "@/components/PageShell";
import { motion, AnimatePresence } from "framer-motion";
import { Award, Clock, Shield, Users, UserCheck, HeartHandshake, Trophy, Star, CheckCircle, Wrench, Newspaper, Quote, ShieldCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router-dom";

const stats = [
  { icon: Clock, value: "50+", label: "Years of Excellence" },
  { icon: Users, value: "50,000+", label: "Happy Cyclists" },
  { icon: Shield, value: "100%", label: "Authorized Dealer" },
  { icon: Award, value: "GCN", label: "Recognized Hub" },
];

const customerStories = [
  {
    name: "Ramesh Chandran",
    role: "Veteran Cyclist & Randonneur",
    bikes: "7 Bikes Bought Over 16 Years",
    comment:
      "I have bought 7 bicycles in the last 16 years. What more should I say. The very idea of cycling landscape what we see in Chennai and beyond all started from here. And the credit goes to none other than Suresh and his team!",
    rating: 5,
  },
  {
    name: "Dr. Arvind Nathan",
    role: "ECR Endurance Rider",
    bikes: "Specialized & Scott Rider",
    comment:
      "Balaji Cycle Store was where I got my first bicycle 25 years ago. Today, Pro-Bikers is still the only place I trust for my high-performance carbon road bikes and ECR weekend prep.",
    rating: 5,
  },
  {
    name: "Priya Sundaram",
    role: "Commuter & Triathlete",
    bikes: "Trek Domane Owner",
    comment:
      "Suresh Sir and his team carry five decades of genuine knowledge. The level of personal attention, wheel truing skill, and bike fitting is unmatched in South India.",
    rating: 5,
  },
];

const achievementsList = [
  {
    title: "5x Trek Dealer Awards 2025",
    description: "Awarded Top Performer in Diamond Category, Road Category, Consumer Campaigns, Retail Incentive, and G.A.R.T Athlete Seeding for Balaji Cycle Agencies / Pro-Bikers.",
  },
  {
    title: "Times of India Feature",
    description: "Featured in national news media for advocating cyclist safety, helmet awareness, and route safety on the ECR (East Coast Road).",
  },
  {
    title: "50+ Years Legacy (Founded as Balaji Cycles)",
    description: "Established in 1975 as Balaji Cycle Store, growing from a humble neighborhood bike shop into Chennai's premier cycling destination.",
  },
  {
    title: "GCN (Global Cycling Network) Recognition",
    description: "Recognized internationally as one of India's benchmark independent bicycle boutiques and expert service hubs.",
  },
];

const About = () => {
  const location = useLocation();
  const [activeIdx, setActiveIdx] = useState(0);
  const [isScrolling, setIsScrolling] = useState(false);
  const scrollTimeout = useRef<NodeJS.Timeout | null>(null);

  // Sync hash links from header dropdown to the wheel active index
  useEffect(() => {
    if (location.hash) {
      const hash = location.hash;
      let targetIdx = -1;
      if (hash === "#owner") targetIdx = 0;
      else if (hash === "#achievements") targetIdx = 1;
      else if (hash === "#customers") targetIdx = 2;

      if (targetIdx !== -1) {
        setActiveIdx(targetIdx);
        const element = document.getElementById("heritage-wheel-section");
        if (element) {
          setTimeout(() => {
            element.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 150);
        }
      }
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [location.hash, location.pathname]);

  // Autoplay auto-rotation effect: rotates every 6 seconds, resetting timer on manual changes
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % 3);
    }, 6000);

    return () => clearInterval(timer);
  }, [activeIdx]);

  // Throttled scroll listener to rotate the wheel on mouse scroll
  const handleWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 30) return; // Skip minor jitter
    if (isScrolling) return;

    setIsScrolling(true);
    if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
    scrollTimeout.current = setTimeout(() => setIsScrolling(false), 900); // 900ms scroll cooldown

    if (e.deltaY > 0) {
      // Scroll down -> go next
      setActiveIdx((prev) => Math.min(prev + 1, 2));
    } else {
      // Scroll up -> go prev
      setActiveIdx((prev) => Math.max(0, prev - 1));
    }
  };

  // Generate spokes for the custom interactive SVG wheel
  const generateSpokes = () => {
    const spokes = [];
    for (let i = 0; i < 36; i++) {
      const angle = (i * 10 * Math.PI) / 180;
      const x2 = 400 + 340 * Math.cos(angle);
      const y2 = 480 + 340 * Math.sin(angle);
      spokes.push(
        <line
          key={i}
          x1="400"
          y1="480"
          x2={x2}
          y2={y2}
          stroke="#94a3b8"
          strokeWidth="1.2"
          opacity="0.5"
        />
      );
    }
    return spokes;
  };

  // Setup the slide content data
  const wheelSlides = [
    {
      id: "owner",
      badge: "Meet Our Owner",
      title: "L. B. Suresh Kumar",
      subtitle: "The Pioneer of Chennai's Cycling Movement",
      image: balajiInsideStore,
      description: (
        <div className="space-y-4 text-slate-700 font-body text-sm md:text-base leading-relaxed">
          <p>
            Suresh's passion for cycling started in the heart of <strong>Balaji Cycle Store</strong>, working directly with riders, repairing hubs, and assembling traditional bicycles by hand.
          </p>
          <p>
            Over the decades, Suresh traveled worldwide to visit leading international cycling exhibitions and manufacturing facilities. He brought high-end carbon road bikes, precision bike fitting, and professional race preparation to Chennai long before they became mainstream.
          </p>
          <p>
            As an avid endurance cyclist riding thousands of kilometers on the East Coast Road (ECR), Suresh has been an active voice advocating for cyclist safety, helmet awareness, and dedicated cycling infrastructure in South India.
          </p>
          <div className="p-5 bg-blue-50/70 rounded-2xl border border-blue-100 relative shadow-sm mt-4">
            <Quote className="w-8 h-8 text-primary/20 absolute top-4 right-4" />
            <p className="italic text-slate-800 font-body text-xs md:text-sm leading-relaxed mb-2">
              "The very idea of cycling landscape what we see in Chennai and beyond started right from fixed-gear commuters to high-end carbon racers. We treat every bike that comes to our shop with genuine craftsmanship and dedication."
            </p>
            <p className="text-[11px] font-heading font-bold text-primary uppercase tracking-wider">— L. B. Suresh Kumar, Founder & Owner</p>
          </div>
        </div>
      ),
    },
    {
      id: "achievements",
      badge: "Achievements",
      title: "Recognized Nationally & Globally",
      subtitle: "Setting the standard for cycling excellence in India",
      image: sureshEcrArticle,
      description: (
        <div className="space-y-5">
          <p className="text-slate-700 font-body text-sm md:text-base leading-relaxed">
            From humble neighborhood roots to global recognition, Pro-Bikers has continuously raised the bar for premium cycling boutiques, authorized dealership service, and consumer advocacy.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {achievementsList.map((item, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-white border border-slate-200 space-y-1 hover:border-primary/50 transition-colors shadow-sm">
                <div className="flex items-center gap-2 text-primary">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <h4 className="font-heading font-bold text-xs text-slate-900">{item.title}</h4>
                </div>
                <p className="text-[11px] text-slate-500 font-body leading-relaxed pl-6">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: "customers",
      badge: "Meet Our Customers",
      title: "Decades of Trust & Community Stories",
      subtitle: "Generations of riders sharing their love of cycling",
      image: balajiStoreVintage,
      description: (
        <div className="space-y-5">
          <p className="text-slate-700 font-body text-sm md:text-base leading-relaxed">
            For 50 years, generations of riders have trusted us. From parents buying their child's very first cycle at Balaji Cycle Store to endurance athletes riding 1,000 km Brevets on Pro-Bikers setups.
          </p>
          <div className="grid grid-cols-1 gap-4">
            {customerStories.slice(0, 2).map((story, i) => (
              <div key={i} className="bg-white p-4 rounded-xl border border-slate-200 relative shadow-sm">
                <div className="flex items-center gap-1 text-amber-500 mb-1">
                  {[...Array(story.rating)].map((_, idx) => (
                    <Star key={idx} className="w-3.5 h-3.5 fill-amber-400" />
                  ))}
                </div>
                <p className="text-xs font-body text-slate-700 italic leading-relaxed mb-2">"{story.comment}"</p>
                <div className="text-[11px] font-heading font-bold text-slate-900">
                  {story.name} <span className="font-normal text-slate-500">| {story.role}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ),
    },
  ];

  return (
    <PageShell>
      {/* Hero Section */}
      <section className="relative min-h-[75vh] flex items-center overflow-hidden bg-slate-950 py-16 md:py-24">
        <div className="absolute inset-0 opacity-25">
          <img src={balajiStoreVintage} alt="Original Balaji Cycle Store 1975" className="w-full h-full object-cover filter contrast-125 blur-sm" />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/90 to-slate-950/80" />
        </div>
        <div className="relative z-10 container mx-auto px-5 md:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left Content */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary/20 text-primary border border-primary/30 rounded-full text-xs font-heading font-bold uppercase tracking-widest">
                <Clock className="w-3.5 h-3.5" />
                Established 1975 • Balaji Cycles to Pro-Bikers
              </div>
              <h1 className="font-heading text-4xl md:text-6xl font-bold text-white leading-tight">
                Our Journey: <br />
                <span className="text-primary">50 Years</span> of Cycling Excellence
              </h1>
              <div className="space-y-4 text-slate-300 font-body text-sm md:text-base leading-relaxed">
                <p>
                  Founded in 1975 as <strong>Balaji Cycle Store</strong>, our story began as a modest neighborhood shop in Chennai selling commuter bicycles, Hartex tyres, and handcrafted spare parts.
                </p>
                <p>
                  For over five decades, through relentless passion and hands-on dedication, we evolved into <strong>Pro-Bikers</strong> — India's premier destination for world-class bicycles, Retül bike fitting, and master workshop service.
                </p>
              </div>

              {/* Award Badges Pill */}
              <div className="pt-2 flex flex-wrap items-center gap-3 text-xs font-heading font-semibold text-slate-200">
                <div className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900/90 rounded-xl border border-amber-500/40 text-amber-400 shadow-sm">
                  <Trophy className="w-4 h-4 shrink-0" />
                  <span>5x Trek Dealer Awards 2025</span>
                </div>
                <div className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900/90 rounded-xl border border-primary/40 text-primary shadow-sm">
                  <Award className="w-4 h-4 shrink-0" />
                  <span>Diamond Category Performer</span>
                </div>
              </div>
            </motion.div>

            {/* Right Hero Featured Image (Suresh with Trek 2025 Dealer Awards) */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="lg:col-span-5 flex justify-center"
            >
              <div className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-slate-800 bg-slate-900 h-[480px] aspect-[4/5]">
                <div className="absolute inset-0 overflow-hidden">
                  <img
                    src={sureshAwards}
                    alt="L. B. Suresh Kumar with 5 Trek Dealer Awards 2025"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-[134%] h-full object-cover max-w-none"
                  />
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent pointer-events-none" />
                <div className="absolute bottom-6 left-6 right-6 text-white z-10">
                  <span className="text-[10px] font-heading font-bold uppercase tracking-widest bg-amber-500 text-black px-2.5 py-1 rounded-full inline-block mb-2">National Winner 2025</span>
                  <h3 className="text-xl font-heading font-bold text-white">L. B. Suresh Kumar</h3>
                  <p className="text-xs text-slate-300 font-body">Winner of 5 Trek Dealer Awards 2025 (Balaji Cycle Agencies / Pro-Bikers)</p>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Stats Counter Bar */}
      <section className="bg-white border-y border-gray-200 py-10 shadow-sm">
        <div className="container mx-auto px-5 md:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {stats.map((stat, i) => {
              const StatIcon = stat.icon;
              return (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, y: 15 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08, duration: 0.4 }}
                  className="p-6 bg-[#F8FAFC] rounded-2xl border border-slate-200 text-center shadow-sm hover:shadow-md transition-all"
                >
                  <StatIcon className="w-8 h-8 text-primary mx-auto mb-2" />
                  <p className="font-heading font-black text-[#111111] text-3xl mb-1">{stat.value}</p>
                  <p className="text-slate-600 font-bold text-xs uppercase tracking-wider font-heading">{stat.label}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Interactive Rotating Wheel Heritage Section */}
      <section
        id="heritage-wheel-section"
        onWheel={handleWheel}
        className="py-20 bg-slate-50 border-b border-gray-200/70 overflow-hidden relative select-none scroll-mt-24"
      >
        <div className="container mx-auto px-5 md:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center min-h-[600px]">
            {/* Left Dynamic Text Panel */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeIdx}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.5 }}
                  className="space-y-4"
                >
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary/10 text-primary rounded-full text-xs font-heading font-bold uppercase tracking-wider">
                    {activeIdx === 0 && <UserCheck className="w-4 h-4" />}
                    {activeIdx === 1 && <Trophy className="w-4 h-4" />}
                    {activeIdx === 2 && <HeartHandshake className="w-4 h-4" />}
                    {wheelSlides[activeIdx].badge}
                  </div>
                  <h2 className="text-3xl md:text-4xl font-heading font-bold text-slate-900 leading-tight">
                    {wheelSlides[activeIdx].title}
                  </h2>
                  <p className="text-sm md:text-base font-heading font-bold text-primary tracking-wide">
                    {wheelSlides[activeIdx].subtitle}
                  </p>
                  <div className="mt-4">
                    {wheelSlides[activeIdx].description}
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Navigation Indicators */}
              <div className="flex items-center gap-4 pt-6">
                <button
                  onClick={() => setActiveIdx((prev) => Math.max(0, prev - 1))}
                  disabled={activeIdx === 0}
                  className="p-3 bg-white border border-slate-200 text-slate-600 rounded-full hover:bg-primary hover:text-white hover:border-primary disabled:opacity-30 disabled:hover:bg-white disabled:hover:text-slate-600 disabled:hover:border-slate-200 transition-all shadow-sm"
                  aria-label="Previous Section"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="flex items-center gap-2">
                  {wheelSlides.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveIdx(idx)}
                      className={`h-2.5 rounded-full transition-all duration-300 ${
                        activeIdx === idx ? "w-8 bg-primary" : "w-2.5 bg-slate-300 hover:bg-slate-400"
                      }`}
                      aria-label={`Go to slide ${idx + 1}`}
                    />
                  ))}
                </div>
                <button
                  onClick={() => setActiveIdx((prev) => Math.min(2, prev + 1))}
                  disabled={activeIdx === 2}
                  className="p-3 bg-white border border-slate-200 text-slate-600 rounded-full hover:bg-primary hover:text-white hover:border-primary disabled:opacity-30 disabled:hover:bg-white disabled:hover:text-slate-600 disabled:hover:border-slate-200 transition-all shadow-sm"
                  aria-label="Next Section"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Right Interactive Wheel Panel */}
            <div className="lg:col-span-6 flex flex-col items-center justify-end relative h-[500px] overflow-hidden">
              <p className="absolute top-2 text-xs font-heading font-semibold text-slate-400 uppercase tracking-widest text-center">
                Scroll Section or Drag wheel to rotate stories
              </p>

              {/* The Wheel Arc Outer Wrapper */}
              <div className="relative w-[800px] h-[500px] flex justify-center items-end select-none">
                {/* Custom SVG Bicycle Wheel */}
                <div
                  className="absolute bottom-[-340px] w-[800px] h-[800px] transition-transform duration-[800ms] ease-[cubic-bezier(0.25,1,0.5,1)]"
                  style={{ transform: `rotate(${(1 - activeIdx) * 35}deg)` }}
                >
                  <svg
                    viewBox="0 0 800 800"
                    className="w-full h-full text-slate-900 pointer-events-none drop-shadow-2xl"
                  >
                    {/* Spokes */}
                    {generateSpokes()}

                    {/* Outer Tire Tread (Details) */}
                    <circle cx="400" cy="480" r="375" stroke="#1e293b" strokeWidth="2" fill="none" />
                    <circle cx="400" cy="480" r="370" stroke="#0f172a" strokeWidth="26" strokeDasharray="6 4" fill="none" />
                    <circle cx="400" cy="480" r="357" stroke="#1e293b" strokeWidth="2" fill="none" />

                    {/* Rim (Alloy/Silver) */}
                    <circle cx="400" cy="480" r="350" stroke="#cbd5e1" strokeWidth="12" fill="none" />
                    <circle cx="400" cy="480" r="344" stroke="#64748b" strokeWidth="2" fill="none" />

                    {/* Hub (Center) */}
                    <circle cx="400" cy="480" r="35" fill="#334155" stroke="#0f172a" strokeWidth="4" />
                    <circle cx="400" cy="480" r="10" fill="#f8fafc" />
                  </svg>
                </div>

                {/* Rotating Cards Container (Rotates with the wheel parent) */}
                <div
                  className="absolute bottom-[-340px] w-[800px] h-[800px] transition-transform duration-[800ms] ease-[cubic-bezier(0.25,1,0.5,1)]"
                  style={{
                    transform: `rotate(${(1 - activeIdx) * 35}deg)`,
                    transformOrigin: "400px 480px",
                  }}
                >
                  {/* Card 0: Meet Our Owner */}
                  <div
                    onClick={() => setActiveIdx(0)}
                    className="absolute cursor-pointer select-none"
                    style={{
                      left: "110px",
                      top: "119px",
                      transformOrigin: "center center",
                    }}
                  >
                    <div
                      className={`w-[180px] h-[230px] rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-lg flex flex-col justify-between p-3 transition-all duration-[800ms] ${
                        activeIdx === 0 ? "scale-110 opacity-100 ring-4 ring-primary/40 border-primary" : "scale-90 opacity-40 hover:opacity-75"
                      }`}
                      style={{
                        transform: `rotate(${(activeIdx - 0) * 35}deg)`,
                      }}
                    >
                      <img src={balajiInsideStore} alt="Suresh Store vintage" className="w-full h-[120px] object-cover rounded-lg" />
                      <div className="text-center pt-2 flex-1 flex flex-col justify-center">
                        <p className="text-[11px] font-heading font-black text-slate-800 leading-tight">L. B. Suresh Kumar</p>
                        <p className="text-[9px] text-slate-400 font-body uppercase mt-0.5 tracking-wider">Founder & Owner</p>
                      </div>
                    </div>
                  </div>

                  {/* Card 1: Achievements */}
                  <div
                    onClick={() => setActiveIdx(1)}
                    className="absolute cursor-pointer select-none"
                    style={{
                      left: "310px",
                      top: "65px",
                      transformOrigin: "center center",
                    }}
                  >
                    <div
                      className={`w-[180px] h-[230px] rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-lg flex flex-col justify-between p-3 transition-all duration-[800ms] ${
                        activeIdx === 1 ? "scale-110 opacity-100 ring-4 ring-primary/40 border-primary" : "scale-90 opacity-40 hover:opacity-75"
                      }`}
                      style={{
                        transform: `rotate(${(activeIdx - 1) * 35}deg)`,
                      }}
                    >
                      <img src={sureshEcrArticle} alt="Achievements Article" className="w-full h-[120px] object-cover rounded-lg" />
                      <div className="text-center pt-2 flex-1 flex flex-col justify-center">
                        <p className="text-[11px] font-heading font-black text-slate-800 leading-tight">National Recognition</p>
                        <p className="text-[9px] text-slate-400 font-body uppercase mt-0.5 tracking-wider">Awards & Media</p>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Meet Our Customers */}
                  <div
                    onClick={() => setActiveIdx(2)}
                    className="absolute cursor-pointer select-none"
                    style={{
                      left: "510px",
                      top: "119px",
                      transformOrigin: "center center",
                    }}
                  >
                    <div
                      className={`w-[180px] h-[230px] rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-lg flex flex-col justify-between p-3 transition-all duration-[800ms] ${
                        activeIdx === 2 ? "scale-110 opacity-100 ring-4 ring-primary/40 border-primary" : "scale-90 opacity-40 hover:opacity-75"
                      }`}
                      style={{
                        transform: `rotate(${(activeIdx - 2) * 35}deg)`,
                      }}
                    >
                      <img src={balajiStoreVintage} alt="Customers Store heritage" className="w-full h-[120px] object-cover rounded-lg" />
                      <div className="text-center pt-2 flex-1 flex flex-col justify-center">
                        <p className="text-[11px] font-heading font-black text-slate-800 leading-tight">Customer Stories</p>
                        <p className="text-[9px] text-slate-400 font-body uppercase mt-0.5 tracking-wider">Decades of Trust</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Our Team Section */}
      <section id="team" className="py-20 bg-slate-50 border-b border-gray-200/60 scroll-mt-24">
        <div className="container mx-auto px-5 md:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary/10 text-primary rounded-full text-xs font-heading font-bold uppercase tracking-wider">
              <Users className="w-4 h-4" />
              Our Team
            </div>
            <h2 className="text-3xl md:text-4xl font-heading font-bold text-[#111111]">
              Meet Our Expert Team
            </h2>
            <p className="text-slate-600 text-sm md:text-base font-body">
              Our master mechanics, wheel builders, and technical specialists are trained to handle elite race bikes, professional fittings, and comprehensive restorations.
            </p>
          </div>

          {/* Full Width Horizontal Team Photo */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-white mb-12"
          >
            <img src={probikersTeamModern} alt="Pro-Bikers Expert Team" className="w-full h-auto object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
            <div className="absolute bottom-6 left-6 right-6 text-white">
              <span className="text-[10px] font-heading font-bold uppercase tracking-widest bg-primary px-3 py-1 rounded-full text-white inline-block mb-2">Master Workshop Crew</span>
              <h3 className="text-2xl md:text-3xl font-heading font-bold">The Pro-Bikers Technical Staff</h3>
              <p className="text-xs md:text-sm text-slate-200 font-body">Decades of combined hands-on craftsmanship and certified technical excellence</p>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white p-6 rounded-2xl border border-[#CCE0F5] shadow-sm">
              <Wrench className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Master Wheel Truers</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Specialists in spoke tensioning, rim truing, and custom handbuilt wheelsets for road and trail.</p>
            </div>
            <div className="bg-white p-6 rounded-2xl border border-[#CCE0F5] shadow-sm">
              <ShieldCheck className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Retül Fit Specialists</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Certified biomechanical bike fitters optimizing cleat alignment, saddle height, and aero position.</p>
            </div>
            <div className="bg-white p-6 rounded-2xl border border-[#CCE0F5] shadow-sm">
              <CheckCircle className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Drivetrain Overhaul</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Certified technicians for Shimano Di2, SRAM AXS, hydraulic brake bleeding, and suspension service.</p>
            </div>
            <div className="bg-white p-6 rounded-2xl border border-[#CCE0F5] shadow-sm">
              <HeartHandshake className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Customer Support</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Dedicated advisors assisting every rider in finding the ideal bicycle size, gear, and accessories.</p>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
};

export default About;
