import balajiStoreVintage from "@/assets/about/balaji_store_vintage.jpg";
import probikersStory from "@/assets/about/probikers_story.jpg";
import balajiInsideStore from "@/assets/about/balaji_inside_store.jpg";
import sureshEcrArticle from "@/assets/about/suresh_ecr_article.jpg";
import sureshAwards from "@/assets/about/suresh_awards.jpg";
import probikersTeamModern from "@/assets/about/probikers_team_modern.jpg";
import ajithCustomer from "@/assets/about/ajith.jpg";
import stalinCustomer from "@/assets/about/stalin.jpg";
import sivaCustomer from "@/assets/about/siva.jpg";
import trishaCustomer from "@/assets/about/trisha.jpg";
import scottAwards2026 from "@/assets/about/scott_awards_2026.jpg";
import raleighMeet2026 from "@/assets/about/raleigh_meet_2026.jpg";
import cannondaleLab71 from "@/assets/about/cannondale_lab71.jpg";
import aboutVideo from "@/assets/about/sudhir_video.mp4";
import aboutVideoPoster from "@/assets/about/sudhir_video_poster.jpg";
import { imageLoadingProps } from "@/lib/image";
import { Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext, type CarouselApi } from "@/components/ui/carousel";
import PageShell from "@/components/PageShell";
import { motion } from "framer-motion";
import { Award, Clock, Shield, Users, UserCheck, HeartHandshake, Trophy, Star, CheckCircle, Wrench, Newspaper, Quote, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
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

const celebrityCustomers = [
  {
    name: "Ajith Kumar",
    subtitle: "Actor & Professional Racer",
    bike: "Scott Addict RC Road Bike",
    image: ajithCustomer,
  },
  {
    name: "M.K. Stalin",
    subtitle: "ex CM of Tamil Nadu",
    bike: "Pedaleze Electric Bike",
    image: stalinCustomer,
  },
  {
    name: "Siva",
    subtitle: "Filmmaker & Director",
    bike: "Trek Marlin Mountain Bike",
    image: sivaCustomer,
  },
  {
    name: "Trisha Krishnan",
    subtitle: "Actress",
    bike: "Trek FX Hybrid Bike",
    image: trishaCustomer,
  },
];

const CustomerCarousel = () => {
  const [api, setApi] = useState<CarouselApi>();
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    if (!api || isHovered) return;
    const interval = setInterval(() => {
      api.scrollNext();
    }, 4000);
    return () => clearInterval(interval);
  }, [api, isHovered]);

  return (
    <div 
      className="relative w-full max-w-md lg:max-w-none px-4 md:px-0"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <Carousel setApi={setApi} className="w-full" opts={{ loop: true }}>
        <CarouselContent>
          {celebrityCustomers.map((customer, idx) => (
            <CarouselItem key={idx}>
              <div className="relative rounded-2xl overflow-hidden shadow-xl border border-slate-200/80 bg-white group w-full">
                <div className="aspect-[1/1] w-full overflow-hidden relative">
                  <img
                    src={customer.image}
                    alt={customer.name}
                    {...imageLoadingProps()}
                    className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none" />
                </div>
                
                <div className="absolute bottom-0 left-0 right-0 p-5 text-white z-10">
                  <h4 className="font-heading font-bold text-lg md:text-xl text-white mb-0.5">
                    {customer.name}
                  </h4>
                  <p className="text-[11px] font-heading font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    {customer.subtitle}
                  </p>
                </div>
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
        <div className="absolute -bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-4 z-20">
          <CarouselPrevious className="static translate-y-0 h-9 w-9 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 shadow-sm" />
          <CarouselNext className="static translate-y-0 h-9 w-9 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 shadow-sm" />
        </div>
      </Carousel>
    </div>
  );
};

const achievementsData = [
  {
    title: "Scott Week 2026 Awards",
    subtitle: "Best Overall Performance and Best Content Creator",
    description: "Best Overall Performance and Best Content Creator - at Scott Week, 2026.",
    image: scottAwards2026,
  },
  {
    title: "Suncross Bikes Milestone 2026",
    subtitle: "Top Performer Award",
    description: "Top Performer Award from Suncross bikes for achieving the milestone of selling 100 pairs of Original 3T Carbon Wheels.",
    image: raleighMeet2026,
  },
  {
    title: "Cannondale LAB71 Limited Edition",
    subtitle: "Elite Toolkit Box Award",
    description: "Probikers received the The Limited Edition Cannondale Lab 71 Toolkit Box - No. 24 out of 30 worldwide.",
    image: cannondaleLab71,
  },
];

const AchievementsCarousel = () => {
  const [api, setApi] = useState<CarouselApi>();
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    if (!api || isHovered) return;
    const interval = setInterval(() => {
      api.scrollNext();
    }, 4500);
    return () => clearInterval(interval);
  }, [api, isHovered]);

  return (
    <div 
      className="relative w-full max-w-md lg:max-w-none px-4 md:px-0"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <Carousel setApi={setApi} className="w-full" opts={{ loop: true }}>
        <CarouselContent>
          {achievementsData.map((item, idx) => (
            <CarouselItem key={idx}>
              <div className="relative rounded-2xl overflow-hidden shadow-xl border border-slate-200/80 bg-white group w-full">
                <div className="aspect-[1/1] w-full overflow-hidden relative">
                  <img
                    src={item.image}
                    alt={item.title}
                    {...imageLoadingProps()}
                    className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none" />
                </div>
                
                <div className="absolute bottom-0 left-0 right-0 p-5 text-white z-10">
                  <h4 className="font-heading font-bold text-lg md:text-xl text-white mb-0.5">
                    {item.title}
                  </h4>
                  <p className="text-[11px] font-heading font-semibold uppercase tracking-wider text-slate-300 mb-2">
                    {item.subtitle}
                  </p>
                  <p className="text-[10px] text-slate-200 font-body leading-relaxed max-w-sm">
                    {item.description}
                  </p>
                </div>
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
        <div className="absolute -bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-4 z-20">
          <CarouselPrevious className="static translate-y-0 h-9 w-9 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 shadow-sm" />
          <CarouselNext className="static translate-y-0 h-9 w-9 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 shadow-sm" />
        </div>
      </Carousel>
    </div>
  );
};

const achievementsList = [
  {
    title: "Scott Week 2026 Awards",
    description: "Best Overall Performance and Best Content Creator - at Scott Week, 2026.",
  },
  {
    title: "Suncross Bikes Milestone 2026",
    description: "Top Performer Award from Suncross bikes for achieving the milestone of selling 100 pairs of Original 3T Carbon Wheels.",
  },
  {
    title: "Cannondale LAB71 Limited Edition",
    description: "Probikers received the The Limited Edition Cannondale Lab 71 Toolkit Box - No. 24 out of 30 worldwide.",
  },
  {
    title: "5x Trek Dealer Awards 2025",
    description: "Awarded Top Performer in Diamond Category, Road Category, Consumer Campaigns, Retail Incentive, and G.A.R.T Athlete Seeding.",
  },
  {
    title: "50+ Years Legacy (Balaji Cycles)",
    description: "Growing from Chennai's humble Balaji Cycles in 1975 to the benchmark Pro-Bikers premier boutique today.",
  },
  {
    title: "Times of India & GCN Features",
    description: "Recognized nationally and internationally for ECR rider safety advocacy and benchmark technical service quality.",
  },
];

const About = () => {
  const location = useLocation();
  // Sync hash links from header dropdown to scroll to the correct section
  useEffect(() => {
    if (location.hash) {
      const hash = location.hash;
      const element = document.querySelector(hash);
      if (element) {
        setTimeout(() => {
          element.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 150);
      }
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [location.hash, location.pathname]);

  // Setup the slide content data
  const wheelSlides = [
    {
      id: "owner",
      badge: "Meet Our Leaders",
      title: "L. B. Suresh Kumar & Viswanath (Vissu)",
      subtitle: "Carrying Forward a 50-Year Legacy",
      image: balajiInsideStore,
      description: (
        <div className="space-y-4 text-slate-700 font-body text-sm md:text-base leading-relaxed">
          <p>
            The foundation of our journey was laid in 1975 by <strong>Mr. L Bala Sundaram</strong>, who established <strong>Balaji Cycles</strong>, which pioneered the distribution of original bicycle spares in India.
          </p>
          <p>
            <strong>Mr. Suresh</strong> joined in 1994, bringing hands-on passion for repairing hubs and building custom setups. In 2000, after graduation, <strong>Mr. Viswanath (Vissu)</strong> joined, cementing the core leadership team.
          </p>
          <p>
            Together, Suresh and Vissu co-founded the <strong>Tamil Nadu Cycling Club</strong> in 2010 to nurture the local community, and launched <strong>Pro-Bikers</strong> in 2012. Under their joint leadership, Pro-Bikers became a global hub for cycling excellence and won the GCN Best Bike Shop in the World award.
          </p>
          <div className="p-5 bg-blue-50/70 rounded-2xl border border-blue-100 relative shadow-sm mt-4">
            <Quote className="w-8 h-8 text-primary/20 absolute top-4 right-4" />
            <p className="italic text-slate-800 font-body text-xs md:text-sm leading-relaxed mb-2">
              "We treat every bike that comes to our shop with genuine craftsmanship and dedication. From commuter cycles to high-end carbon racers, cycling is truly in our blood."
            </p>
            <p className="text-[11px] font-heading font-bold text-primary uppercase tracking-wider">— Suresh & Vissu, Leaders & Co-owners</p>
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
            For 50 years, generations of riders have trusted us. From parents buying their child's very first cycle at Balaji Cycles to endurance athletes riding 1,000 km Brevets on Pro-Bikers setups.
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
      {/* Sections slide in from the side; clip so they never widen the page (overflow-x: clip keeps sticky/scroll behaviour) */}
      <div className="overflow-x-clip">
      {/* Hero Section */}
      <section id="journey" className="relative min-h-[75vh] flex items-center overflow-hidden bg-slate-950 py-16 md:py-24 scroll-mt-24">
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
                  Our story began in 1975 with the inception of <strong>Balaji Cycles</strong> by Mr. L Bala Sundaram, establishing Chennai's first organization to deal with original spares in India.
                </p>
                <p>
                  Over five decades of growth, co-owners Mr. Suresh (who joined in 1994) and Mr. Viswanath (Vissu, who joined in 2000) evolved the business into <strong>Pro-Bikers</strong> in 2012. Today, we stand as one of India's largest and most trusted premium cycling destinations.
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
                    {...imageLoadingProps()}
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
      <section id="stats" className="bg-white border-y border-gray-200 py-10 shadow-sm scroll-mt-24">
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

      {/* Video Section */}
      <section className="py-20 bg-slate-900 text-white scroll-mt-24">
        <div className="container mx-auto px-5 md:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left side: Video info */}
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary/20 text-primary border border-primary/30 rounded-full text-xs font-heading font-bold uppercase tracking-widest">
                <Clock className="w-3.5 h-3.5" />
                Experience Pro-Bikers
              </div>
              <h2 className="text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-5xl lg:text-4xl xl:text-5xl font-heading font-bold text-white leading-tight uppercase tracking-tight">
                Our Workshop <br />
                <span className="text-primary">In Action</span>
              </h2>
              <p className="text-slate-300 text-sm md:text-base font-body leading-relaxed">
                Take a virtual tour of our state-of-the-art workshop and store in Chennai. Witness our master mechanics building, truing, and tuning precision setups for riders across India.
              </p>
            </div>
            
            {/* Right side: Video player */}
            <div className="lg:col-span-7 flex justify-center w-full">
              <div className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-slate-800 bg-slate-950 w-full max-w-2xl aspect-[16/9]">
                <video
                  src={aboutVideo}
                  poster={aboutVideoPoster}
                  controls
                  className="w-full h-full object-cover"
                  preload="none"
                  playsInline
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Heritage Timeline Section */}
      <section id="timeline" className="py-20 bg-slate-50/50 border-b border-gray-200/60 scroll-mt-24">
        <div className="container mx-auto px-5 md:px-8">
          <div className="text-center max-w-2xl mx-auto mb-16 space-y-3">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary/10 text-primary rounded-full text-xs font-heading font-bold uppercase tracking-wider">
              <Trophy className="w-4 h-4 text-primary" />
              Our Timeline
            </div>
            <h2 className="text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-4xl font-heading font-bold text-[#111111] uppercase tracking-tight">
              Heritage & Key Milestones
            </h2>
            <p className="text-slate-600 text-sm md:text-base font-body">
              How we grew from a single local cycle shop to the Best Bike Shop in the World.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            {/* Left: The Timeline Image */}
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="lg:col-span-6 flex justify-center"
            >
              <div className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-white bg-white group w-full max-w-lg">
                <img
                  src={probikersStory}
                  alt="The Story of Pro-Bikers Timeline Poster"
                  width={819}
                  height={1024}
                  {...imageLoadingProps()}
                  className="w-full h-auto object-cover"
                />
              </div>
            </motion.div>

            {/* Right: Chronological List of Milestones */}
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="lg:col-span-6 space-y-6"
            >
              <div className="relative border-l-2 border-primary/30 pl-6 ml-2 space-y-8">
                {[
                  { year: "1975", title: "Inception of Balaji Cycles", desc: "Founded by Mr. L Bala Sundaram as a pioneering neighborhood cycle shop in Chennai." },
                  { year: "1980", title: "Original Spares Pioneer", desc: "Balaji Cycles became the first organization to deal with original spares in India, setting a benchmark for quality." },
                  { year: "1994", title: "Mr. Suresh Joins", desc: "Mr. Suresh joined Balaji Cycles, bringing handcrafting expertise and hands-on dedication to local riders." },
                  { year: "2000", title: "Mr. Viswanath (Vissu) Joins", desc: "After graduation, Mr. Viswanath (aka Vissu) joined Balaji Cycles, strengthening the leadership team." },
                  { year: "2005", title: "Premium International Bikes", desc: "Launched premium international bikes in India, later becoming a trendsetter in the country's high-end cycling scene." },
                  { year: "2010", title: "Co-founded Tamil Nadu Cycling Club", desc: "Co-founded the Tamil Nadu Cycling Club (TCC) to foster and encourage the local cycling community." },
                  { year: "2012", title: "Launch of Pro-Bikers", desc: "Officially launched Pro-Bikers in India as a premium boutique for high-performance biking." },
                  { year: "2015", title: "World Travelers Hub", desc: "Recognized as a premier cycling hub for international and world travelers passing through South India." },
                  { year: "2019", title: "Scale Expansion", desc: "Grew to become one of the largest and most successful premium cycling businesses in India." },
                  { year: "2022", title: "GCN Award Winner", desc: "Won the prestigious Global Cycling Network (GCN) Award for 'The Best Bike Shop in the World'." },
                ].map((milestone, idx) => (
                  <div key={idx} className="relative group">
                    {/* Circle Bullet */}
                    <div className="absolute -left-[31px] top-1.5 w-4 h-4 rounded-full border-2 border-primary bg-white group-hover:bg-primary transition-colors duration-300 z-10" />
                    
                    {/* Content */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-sm hover:shadow-md transition-all hover:border-primary/30">
                      <span className="inline-block text-xs font-heading font-black text-primary tracking-widest uppercase mb-1">
                        {milestone.year}
                      </span>
                      <h4 className="font-heading font-bold text-base text-slate-900 leading-snug">
                        {milestone.title}
                      </h4>
                      <p className="text-slate-600 font-body text-xs md:text-sm mt-1 leading-relaxed">
                        {milestone.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Interactive Rotating Wheel Heritage Section */}
      <section className="scroll-mt-24">
        {wheelSlides.map((slide, idx) => {
          const isEven = idx % 2 === 0;
          return (
            <div
              key={slide.id}
              id={slide.id}
              className={`py-20 border-b border-slate-100 last:border-b-0 scroll-mt-24 transition-all duration-300 ${
                idx % 2 === 1 ? "bg-slate-50/70" : "bg-white"
              }`}
            >
              <div className="container mx-auto px-5 md:px-8">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
                  <motion.div
                    initial={{ opacity: 0, x: isEven ? -50 : 50 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true, margin: "-100px" }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                    className={`lg:col-span-5 flex justify-center ${
                      isEven ? "lg:order-first" : "lg:order-last"
                    }`}
                  >
                    {slide.id === "customers" ? (
                      <CustomerCarousel />
                    ) : slide.id === "achievements" ? (
                      <AchievementsCarousel />
                    ) : (
                      <div className="relative rounded-2xl overflow-hidden shadow-xl border border-slate-200/80 bg-white group max-w-md lg:max-w-none w-full">
                        <div className="aspect-[4/3] w-full overflow-hidden">
                          <img
                            src={slide.image}
                            alt={slide.title}
                            {...imageLoadingProps()}
                            className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                          />
                        </div>
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/10 to-transparent pointer-events-none" />
                      </div>
                    )}
                  </motion.div>

                  {/* Content Column */}
                  <motion.div
                    initial={{ opacity: 0, x: isEven ? 50 : -50 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true, margin: "-100px" }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                    className={`lg:col-span-7 space-y-5 ${
                      isEven ? "lg:order-last" : "lg:order-first"
                    }`}
                  >
                    <div className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-heading font-bold uppercase tracking-wider ${
                      slide.id === "owner" 
                        ? "bg-primary/10 text-primary border border-primary/20" 
                        : slide.id === "achievements"
                        ? "bg-amber-500/10 text-amber-700 border border-amber-500/20"
                        : "bg-rose-500/10 text-rose-700 border border-rose-500/20"
                    }`}>
                      {slide.id === "owner" && <UserCheck className="w-4 h-4" />}
                      {slide.id === "achievements" && <Trophy className="w-4 h-4 text-amber-500" />}
                      {slide.id === "customers" && <HeartHandshake className="w-4 h-4 text-rose-500" />}
                      {slide.badge}
                    </div>

                    <h2 className="text-3xl md:text-4xl font-heading font-bold text-slate-900 leading-tight">
                      {slide.title}
                    </h2>
                    
                    <p className="text-sm md:text-base font-heading font-semibold text-primary tracking-wide">
                      {slide.subtitle}
                    </p>

                    <div className="mt-4">
                      {slide.description}
                    </div>
                  </motion.div>
                </div>
              </div>
            </div>
          );
        })}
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
            <img src={probikersTeamModern} alt="Pro-Bikers Expert Team" width={1024} height={384} {...imageLoadingProps()} className="w-full h-auto object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
            <div className="absolute bottom-6 left-6 right-6 text-white">
              <span className="text-[10px] font-heading font-bold uppercase tracking-widest bg-primary px-3 py-1 rounded-full text-white inline-block mb-2">Master Workshop Crew</span>
              <h3 className="text-2xl md:text-3xl font-heading font-bold">The Pro-Bikers Technical Staff</h3>
              <p className="text-xs md:text-sm text-slate-200 font-body">Decades of combined hands-on craftsmanship and certified technical excellence</p>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-sm">
              <Wrench className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Master Wheel Truers</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Specialists in spoke tensioning, rim truing, and custom handbuilt wheelsets for road and trail.</p>
            </div>
            <div className="bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-sm">
              <ShieldCheck className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Retül Fit Specialists</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Certified biomechanical bike fitters optimizing cleat alignment, saddle height, and aero position.</p>
            </div>
            <div className="bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-sm">
              <CheckCircle className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Drivetrain Overhaul</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Certified technicians for Shimano Di2, SRAM AXS, hydraulic brake bleeding, and suspension service.</p>
            </div>
            <div className="bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-sm">
              <HeartHandshake className="w-8 h-8 text-primary mb-3" />
              <h4 className="font-heading font-bold text-lg text-[#111111]">Customer Support</h4>
              <p className="text-xs text-slate-500 font-body leading-relaxed mt-2">Dedicated advisors assisting every rider in finding the ideal bicycle size, gear, and accessories.</p>
            </div>
          </div>
        </div>
      </section>
      </div>
    </PageShell>
  );
};

export default About;
