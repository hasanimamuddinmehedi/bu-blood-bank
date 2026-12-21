"use client";

import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Droplet,
  HeartPulse,
  Image as ImageIcon,
  Info,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Trophy,
  UsersRound,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { MotionConfig, motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { closeBloodRequestAction } from "@/app/actions/community-actions";
import { getFirebaseAppCheckToken } from "@/lib/firebase/client";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppTopbar } from "@/components/layout/app-topbar";
import { MobileNavigation } from "@/components/layout/mobile-navigation";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { PostDialog } from "@/components/feed/post-dialog";
import { RequestDialog } from "@/components/requests/request-dialog";
import type { Locale, Section } from "@/types/app";
import type { DashboardContent } from "@/lib/community/get-dashboard-content";

type CopyKey = keyof typeof messages.en;

const messages = {
  en: {
    search: "Search donors, posts, or anything...",
    home: "Home",
    donors: "Find Donors",
    requests: "Blood Requests",
    events: "Campaigns & Events",
    stories: "Donation Stories",
    profile: "My Profile",
    about: "About Us",
    contact: "Contact",
    welcome: "BU Blood Bank",
    tagline: "Every Drop. Every Donor. Every Life.",
    intro: "A university-wide digital blood donation community initiated by BU CSE Club, Bandarban University.",
    donate: "Donate Blood",
    learn: "Learn More",
    totalDonors: "Total Donors",
    unitsDonated: "Units Donated",
    livesImpacted: "Lives Impacted",
    quickFind: "Find Donors",
    quickRequest: "Request Blood",
    quickEvents: "Upcoming Events",
    achievements: "Achievements",
    gallery: "Our Gallery",
    donorMap: "BU Donor Map",
    emergency: "Emergency Blood Request",
    urgent: "URGENT",
    patient: "Patient",
    bloodGroup: "Blood Group",
    quantity: "Qty",
    hospital: "Hospital",
    needed: "Needed",
    viewDetails: "View Details",
    upcoming: "Upcoming Event",
    viewAll: "View All",
    campaign: "Blood Donation Campaign",
    beHero: '"Be a Hero"',
    register: "Register Now",
    community: "Community Feed",
    all: "All",
    donation: "Donation",
    awareness: "Awareness",
    event: "Event",
    announcement: "Announcement",
    createPost: "Create Post",
    verifiedDonor: "Verified Donor",
    hoursAgo: "2 hours ago",
    profileTitle: "My Profile",
    viewProfile: "View Profile",
    semester: "CSE · 6th Semester",
    lastDonated: "Last Donated",
    monthsAgo: "8 months ago",
    yourImpact: "Your Impact",
    donations: "Donations",
    together: "Together for a Healthier BU Community",
    postPlaceholder: "Share a story, activity or a moment of kindness...",
    requestTitle: "Create a blood request",
    units: "Units needed",
    neededBy: "Needed by",
    details: "Details",
    close: "Close",
    submit: "Submit for review",
    requestNote: "Admins review every request before publication. Hospital staff make all transfusion decisions.",
    postTitle: "Create a community post",
    postType: "Post type",
    publish: "Publish post",
    noResults: "No matches found. Try another search.",
    availability: "Available donors only",
    available: "Available",
    contactDonor: "Request contact",
    interested: "I can help",
    responded: "You responded",
    eventsTitle: "Campaigns & Events",
    donorsTitle: "Find Donors",
    requestsTitle: "Blood Requests",
    storiesTitle: "Donation Stories",
    profileHeading: "Your community profile",
    donorsIntro: "Browse approved donor profiles. Contact details and private preferences are never shown.",
    requestsIntro: "Approved requests appear here. New requests are reviewed before they are visible to approved members.",
    eventsIntro: "Campaign and event listings will appear after the backend is connected.",
    storiesIntro: "Community posts are reviewed before they are visible to approved members.",
    profileIntro: "Sign in to manage your member profile and donor preferences.",
    groupFilter: "All blood groups",
    department: "Department",
    allDepartments: "All departments",
    cse: "CSE",
    business: "Business",
    english: "English",
    registerd: "Registered",
    responses: "responses",
    attending: "attending",
    editProfile: "Edit profile",
    hospitalPlaceholder: "Hospital or medical facility",
    notifications: "Notifications",
    noNotifications: "Notifications are not connected yet.",
    guest: "Guest",
    accountPlaceholder: "Sign in or create an account",
    backendUnavailable: "Only approved members can submit. Administrators review all posts and requests before publication.",
    validationPassed: "Submissions are saved as pending and are not public until reviewed.",
    validateRequest: "Submit request",
    validatePost: "Submit post",
    submitting: "Submitting…",
    submitError: "We could not submit this content.",
    submitSuccess: "Submitted for administrator review. It will not be public until approved.",
    errorNotConfigured: "The community service is not configured.",
    errorNotSignedIn: "Sign in with an approved member account to continue.",
    errorEmailUnverified: "Verify your email address before continuing.",
    errorMembership: "Only approved members may submit community content.",
    errorSaveFailed: "The content did not pass validation or could not be saved.",
    errorNotFound: "The request is no longer available or could not be updated.",
    communityMember: "BU community member",
    pending: "Pending review",
    approved: "Reviewed",
    rejected: "Not approved",
    closed: "Closed",
    closeRequest: "Close request",
    requestReview: "This request is awaiting administrator review.",
    postReview: "This post is awaiting administrator review and is visible only to you.",
    noRequests: "No approved active requests yet.",
    noPosts: "No approved community posts yet.",
    demo: "Community posts and blood requests are reviewed before publication",
    selectGroup: "Select group",
    invalidField: "Check this field and try again.",
    noDonors: "No donor profiles are currently available to approved members.",
    viewDonorProfile: "View profile",
    lastVerifiedDonation: "Last verified donation",
    noEvents: "No live campaigns or events are available.",
    noProfile: "Sign in to open your member profile.",
    noLiveStats: "Live community statistics are not connected yet.",
    today: "Today",
    campus: "BU Campus",
    reset: "Reset",
    donorSafety: "Blood group filtering does not confirm clinical compatibility. Please follow guidance from qualified medical professionals.",
    noPhone: "Phone numbers are never shown in donor search.",
    darkMode: "Toggle dark mode",
    language: "Switch language",
    menu: "Open menu",
    closeMenu: "Close menu",
    like: "Like",
    comment: "Comment",
    share: "Share",
    postBy: "BU CSE Club",
    official: "Official",
    verifiedLabel: "Verified donor",
    activeDonors: "Active donors",
    unavailable: "Unavailable",
    copiedMessage: "Link copied",
    copyFailed: "Clipboard is unavailable. Please copy the page URL manually.",
    preferenceError: "Your browser could not save this preference.",
    bannerHeadline: "Donate Blood",
    bannerSubhead: "Be the Reason for Someone’s Smile",
  },
  bn: {
    search: "দাতা, পোস্ট বা যেকোনো কিছু খুঁজুন...",
    home: "হোম",
    donors: "দাতা খুঁজুন",
    requests: "রক্তের অনুরোধ",
    events: "ক্যাম্পেইন ও ইভেন্ট",
    stories: "রক্তদানের গল্প",
    profile: "আমার প্রোফাইল",
    about: "আমাদের সম্পর্কে",
    contact: "যোগাযোগ",
    welcome: "BU Blood Bank",
    tagline: "প্রতি ফোঁটা। প্রতি দাতা। প্রতিটি জীবন।",
    intro: "বান্দরবান বিশ্ববিদ্যালয়ের BU CSE Club-এর উদ্যোগে বিশ্ববিদ্যালয়ব্যাপী রক্তদান কমিউনিটি।",
    donate: "রক্তদান করুন",
    learn: "আরও জানুন",
    totalDonors: "মোট দাতা",
    unitsDonated: "রক্তদানের ইউনিট",
    livesImpacted: "উপকৃত জীবন",
    quickFind: "দাতা খুঁজুন",
    quickRequest: "রক্তের অনুরোধ",
    quickEvents: "আসন্ন ইভেন্ট",
    achievements: "অর্জন",
    gallery: "আমাদের গ্যালারি",
    donorMap: "BU দাতা মানচিত্র",
    emergency: "জরুরি রক্তের অনুরোধ",
    urgent: "জরুরি",
    patient: "রোগী",
    bloodGroup: "রক্তের গ্রুপ",
    quantity: "পরিমাণ",
    hospital: "হাসপাতাল",
    needed: "প্রয়োজন",
    viewDetails: "বিস্তারিত দেখুন",
    upcoming: "আসন্ন ইভেন্ট",
    viewAll: "সব দেখুন",
    campaign: "রক্তদান ক্যাম্পেইন",
    beHero: "হিরো হোন",
    register: "নিবন্ধন করুন",
    community: "কমিউনিটি ফিড",
    all: "সব",
    donation: "রক্তদান",
    awareness: "সচেতনতা",
    event: "ইভেন্ট",
    announcement: "ঘোষণা",
    createPost: "পোস্ট তৈরি",
    verifiedDonor: "যাচাইকৃত দাতা",
    hoursAgo: "২ ঘণ্টা আগে",
    profileTitle: "আমার প্রোফাইল",
    viewProfile: "প্রোফাইল দেখুন",
    semester: "CSE · ৬ষ্ঠ সেমিস্টার",
    lastDonated: "সর্বশেষ রক্তদান",
    monthsAgo: "৮ মাস আগে",
    yourImpact: "আপনার অবদান",
    donations: "রক্তদান",
    together: "সুস্থ BU কমিউনিটির জন্য একসাথে",
    postPlaceholder: "একটি গল্প, কার্যক্রম বা ভালো মুহূর্ত শেয়ার করুন...",
    requestTitle: "রক্তের অনুরোধ তৈরি",
    units: "প্রয়োজনীয় ইউনিট",
    neededBy: "প্রয়োজনের সময়",
    details: "বিস্তারিত",
    close: "বন্ধ করুন",
    submit: "রিভিউয়ের জন্য জমা দিন",
    requestNote: "প্রকাশের আগে অ্যাডমিন প্রতিটি অনুরোধ যাচাই করেন। রক্ত সঞ্চালনের সিদ্ধান্ত হাসপাতালের কর্মীরা নেন।",
    postTitle: "কমিউনিটি পোস্ট তৈরি",
    postType: "পোস্টের ধরন",
    publish: "পোস্ট প্রকাশ করুন",
    noResults: "কোনো ফলাফল নেই। অন্য কিছু দিয়ে খুঁজুন।",
    availability: "শুধু প্রস্তুত দাতা",
    available: "প্রস্তুত",
    contactDonor: "যোগাযোগের অনুরোধ",
    interested: "আমি সাহায্য করতে পারি",
    responded: "আপনি সাড়া দিয়েছেন",
    eventsTitle: "ক্যাম্পেইন ও ইভেন্ট",
    donorsTitle: "দাতা খুঁজুন",
    requestsTitle: "রক্তের অনুরোধ",
    storiesTitle: "রক্তদানের গল্প",
    profileHeading: "আপনার কমিউনিটি প্রোফাইল",
    donorsIntro: "অনুমোদিত দাতার প্রোফাইল দেখুন। যোগাযোগের তথ্য ও ব্যক্তিগত পছন্দ কখনো দেখানো হয় না।",
    requestsIntro: "অনুমোদিত অনুরোধ এখানে দেখা যাবে। প্রকাশের আগে প্রতিটি অনুরোধ পর্যালোচনা করা হয়।",
    eventsIntro: "ব্যাকএন্ড যুক্ত হলে ক্যাম্পেইন ও ইভেন্টের তথ্য দেখানো হবে।",
    storiesIntro: "অনুমোদিত সদস্যদের দেখানোর আগে কমিউনিটি পোস্ট পর্যালোচনা করা হয়।",
    profileIntro: "সদস্য প্রোফাইল ও দাতার পছন্দ পরিচালনা করতে সাইন ইন করুন।",
    groupFilter: "সব রক্তের গ্রুপ",
    department: "বিভাগ",
    allDepartments: "সব বিভাগ",
    cse: "CSE",
    business: "ব্যবসায় শিক্ষা",
    english: "ইংরেজি",
    registerd: "নিবন্ধিত",
    responses: "জন সাড়া দিয়েছেন",
    attending: "অংশ নিচ্ছেন",
    editProfile: "প্রোফাইল সম্পাদনা",
    hospitalPlaceholder: "হাসপাতাল বা চিকিৎসা কেন্দ্র",
    notifications: "বিজ্ঞপ্তি",
    noNotifications: "বিজ্ঞপ্তি সেবা এখনো সংযুক্ত নয়।",
    guest: "অতিথি",
    accountPlaceholder: "সাইন ইন বা অ্যাকাউন্ট তৈরি করুন",
    backendUnavailable: "শুধু অনুমোদিত সদস্যরা জমা দিতে পারবেন। প্রকাশের আগে অ্যাডমিন সব পোস্ট ও অনুরোধ পর্যালোচনা করেন।",
    validationPassed: "জমা দিলে তথ্য অপেক্ষমাণ থাকবে; পর্যালোচনার আগে অন্য সদস্যরা দেখতে পাবেন না।",
    validateRequest: "অনুরোধ জমা দিন",
    validatePost: "পোস্ট জমা দিন",
    submitting: "জমা হচ্ছে…",
    submitError: "তথ্য জমা দেওয়া যায়নি।",
    submitSuccess: "অ্যাডমিন পর্যালোচনার জন্য জমা হয়েছে। অনুমোদনের আগে এটি প্রকাশিত হবে না।",
    errorNotConfigured: "কমিউনিটি সেবা কনফিগার করা নেই।",
    errorNotSignedIn: "চালিয়ে যেতে অনুমোদিত সদস্য অ্যাকাউন্টে সাইন ইন করুন।",
    errorEmailUnverified: "চালিয়ে যাওয়ার আগে ইমেইল যাচাই করুন।",
    errorMembership: "শুধু অনুমোদিত সদস্যরা কমিউনিটি কনটেন্ট জমা দিতে পারবেন।",
    errorSaveFailed: "তথ্য যাচাই বা সংরক্ষণ করা যায়নি।",
    errorNotFound: "অনুরোধটি আর পাওয়া যাচ্ছে না বা পরিবর্তন করা যায়নি।",
    communityMember: "BU কমিউনিটি সদস্য",
    pending: "পর্যালোচনাধীন",
    approved: "পর্যালোচিত",
    rejected: "অনুমোদিত নয়",
    closed: "বন্ধ",
    closeRequest: "অনুরোধ বন্ধ করুন",
    requestReview: "অনুরোধটি অ্যাডমিন পর্যালোচনার অপেক্ষায় আছে।",
    postReview: "পোস্টটি অ্যাডমিন পর্যালোচনার অপেক্ষায় এবং শুধু আপনি দেখতে পাচ্ছেন।",
    noRequests: "এখনো কোনো অনুমোদিত সক্রিয় অনুরোধ নেই।",
    noPosts: "এখনো কোনো অনুমোদিত কমিউনিটি পোস্ট নেই।",
    demo: "কমিউনিটি পোস্ট ও রক্তের অনুরোধ প্রকাশের আগে পর্যালোচনা করা হয়",
    selectGroup: "গ্রুপ নির্বাচন করুন",
    invalidField: "এই তথ্যটি যাচাই করে আবার চেষ্টা করুন।",
    noDonors: "অনুমোদিত সদস্যদের জন্য বর্তমানে কোনো দাতা প্রোফাইল নেই।",
    viewDonorProfile: "প্রোফাইল দেখুন",
    lastVerifiedDonation: "সর্বশেষ যাচাইকৃত রক্তদান",
    noEvents: "কোনো লাইভ ক্যাম্পেইন বা ইভেন্ট নেই।",
    noProfile: "সদস্য প্রোফাইল খুলতে সাইন ইন করুন।",
    noLiveStats: "কমিউনিটির লাইভ পরিসংখ্যান এখনো সংযুক্ত নয়।",
    today: "আজ",
    campus: "BU ক্যাম্পাস",
    reset: "রিসেট",
    donorSafety: "রক্তের গ্রুপ দিয়ে ফিল্টার করা চিকিৎসাগত সামঞ্জস্য নিশ্চিত করে না। যোগ্য চিকিৎসকের পরামর্শ অনুসরণ করুন।",
    noPhone: "দাতার তালিকায় ফোন নম্বর দেখানো হয় না।",
    darkMode: "ডার্ক মোড পরিবর্তন",
    language: "ভাষা পরিবর্তন",
    menu: "মেনু খুলুন",
    closeMenu: "মেনু বন্ধ করুন",
    like: "লাইক",
    comment: "মন্তব্য",
    share: "শেয়ার",
    postBy: "BU CSE Club",
    official: "অফিশিয়াল",
    verifiedLabel: "যাচাইকৃত দাতা",
    activeDonors: "সক্রিয় দাতা",
    unavailable: "প্রস্তুত নন",
    copiedMessage: "লিংক কপি হয়েছে",
    copyFailed: "ক্লিপবোর্ড ব্যবহার করা যাচ্ছে না। পেজের লিংকটি নিজে কপি করুন।",
    preferenceError: "আপনার ব্রাউজারে এই পছন্দটি সংরক্ষণ করা যায়নি।",
    bannerHeadline: "রক্তদান করুন",
    bannerSubhead: "কারও হাসির কারণ হোন",
  },
} as const;

const navItems: { key: Section; label: CopyKey; icon: LucideIcon }[] = [
  { key: "home", label: "home", icon: UsersRound },
  { key: "donors", label: "donors", icon: Search },
  { key: "requests", label: "requests", icon: Droplet },
  { key: "events", label: "events", icon: CalendarDays },
  { key: "stories", label: "stories", icon: ImageIcon },
  { key: "profile", label: "profile", icon: Info },
];

const groups = ["All", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

function CommunityPostCard({
  post,
  kindLabel,
  authorLabel,
  dateLocale,
  pendingLabel,
  pendingNotice,
  showPendingNotice,
}: {
  post: DashboardContent["posts"][number];
  kindLabel: string;
  authorLabel: string;
  dateLocale: string;
  pendingLabel: string;
  pendingNotice: string;
  showPendingNotice: boolean;
}) {
  return (
    <article className="post-card">
      <div className="post-card__header">
        <div className="avatar">BU</div>
        <div className="post-card__author">
          <div className="post-card__name"><strong>{authorLabel}</strong></div>
          <span>{kindLabel} · {new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium" }).format(new Date(post.created_at))}</span>
        </div>
        {post.status === "pending" && <span className="status-pill">{pendingLabel}</span>}
      </div>
      <p className="post-card__text">{post.details}</p>
      {post.status === "pending" && showPendingNotice && <p className="safety-note">{pendingNotice}</p>}
    </article>
  );
}

export function DashboardApp({ content }: { content: DashboardContent }) {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [section, setSection] = useState<Section>("home");
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [modal, setModal] = useState<"request" | "post" | null>(null);
  const [toast, setToast] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedFilter, setFeedFilter] = useState<"All" | "awareness" | "donation" | "announcement">("All");
  const [selectedGroup, setSelectedGroup] = useState("All");
  const [selectedDonorGroup, setSelectedDonorGroup] = useState("All");
  const [selectedDepartment, setSelectedDepartment] = useState("All");
  const [availableDonorsOnly, setAvailableDonorsOnly] = useState(false);
  const [isClosingRequest, startClosingRequest] = useTransition();

  useEffect(() => {
    const preferenceTimer = window.setTimeout(() => {
      try {
        const savedLocale = window.localStorage.getItem("bu-blood-bank-locale");
        const savedTheme = window.localStorage.getItem("bu-blood-bank-theme");
        if (savedLocale === "en" || savedLocale === "bn") setLocale(savedLocale);
        if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      } catch {
        setToast(messages.en.preferenceError);
      } finally {
        setPreferencesLoaded(true);
      }
    }, 0);

    return () => window.clearTimeout(preferenceTimer);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.theme = theme;
  }, [locale, theme]);

  const t = (key: CopyKey) => messages[locale][key];

  const visiblePosts = content.posts.filter((post) =>
    (feedFilter === "All" || post.kind === feedFilter) &&
    (!query || post.details.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
  );
  const visibleRequests = content.requests.filter((request) =>
    (selectedGroup === "All" || request.blood_group === selectedGroup) &&
    (!query || `${request.hospital} ${request.location}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
  );
  const donorDepartments = [...new Set(content.donors.map((donor) => donor.department))].sort();
  const visibleDonors = content.donors.filter((donor) =>
    (selectedDonorGroup === "All" || donor.blood_group === selectedDonorGroup) &&
    (selectedDepartment === "All" || donor.department === selectedDepartment) &&
    (!availableDonorsOnly || donor.availability_status === "available") &&
    (!query || `${donor.full_name} ${donor.department} ${donor.program} ${donor.blood_group}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())),
  );
  const urgentRequest = content.requests.find(
    (request) => request.urgency === "critical" || request.urgency === "urgent",
  );

  function closeRequest(requestId: string) {
    if (!window.confirm("Mark this request fulfilled? This will stop further donor responses.")) return;
    startClosingRequest(async () => {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await closeBloodRequestAction(requestId, appCheckToken ?? "");
      if (result.error) {
        showToast(result.error === "not_found" ? t("errorNotFound") : t("submitError"));
        return;
      }
      showToast(t("closed"));
      router.refresh();
    });
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2800);
  }

  function toggleLanguage() {
    const nextLocale = locale === "en" ? "bn" : "en";
    setLocale(nextLocale);
    try {
      window.localStorage.setItem("bu-blood-bank-locale", nextLocale);
    } catch {
      showToast(t("preferenceError"));
    }
    window.dispatchEvent(new CustomEvent("bu-blood-bank-locale-change", { detail: nextLocale }));
  }

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    try {
      window.localStorage.setItem("bu-blood-bank-theme", nextTheme);
    } catch {
      showToast(t("preferenceError"));
    }
  }

  const titleKey: Record<Section, CopyKey> = {
    home: "welcome",
    donors: "donorsTitle",
    requests: "requestsTitle",
    events: "eventsTitle",
    stories: "storiesTitle",
    profile: "profileHeading",
  };
  const subtitleKey: Record<Section, CopyKey> = {
    home: "intro",
    donors: "donorsIntro",
    requests: "requestsIntro",
    events: "eventsIntro",
    stories: "storiesIntro",
    profile: "profileIntro",
  };

  if (!preferencesLoaded) return <DashboardSkeleton />;

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        className={`app-shell ${theme === "light" ? "app-shell--light" : ""}`}
        initial={false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.35 }}
        lang={locale}
      >
        <AppSidebar
          activeSection={section}
          isOpen={menuOpen}
          items={navItems.map(({ key, label, icon }) => ({
            key,
            label: t(label),
            icon,
          }))}
          requestCount={content.requests.length}
          labels={{
            closeMenu: t("closeMenu"),
            home: t("welcome"),
            donateBlood: t("donate"),
            saveLives: "Save Lives",
            together: t("together"),
            university: "Bandarban University",
            about: t("about"),
            contact: t("contact"),
            mainNavigation: "Main navigation",
            club: "BU CSE CLUB",
            community: "COMMUNITY",
          }}
          onClose={() => setMenuOpen(false)}
          onNavigate={(nextSection) => {
            setSection(nextSection);
            setMenuOpen(false);
          }}
        />
        <AppTopbar
          query={query}
          theme={theme}
          currentUserId={content.currentUserId}
          locale={locale}
          notificationsOpen={notificationsOpen}
          notificationItems={[]}
          labels={{
            menu: t("menu"),
            search: t("search"),
            clearSearch: "Clear search",
            notifications: t("notifications"),
            noNotifications: t("noNotifications"),
            darkMode: t("darkMode"),
            language: locale === "en" ? "বাংলা" : "English",
            guest: t("guest"),
            accountPlaceholder: t("accountPlaceholder"),
          }}
          onQueryChange={setQuery}
          onOpenMenu={() => setMenuOpen(true)}
          onToggleNotifications={() =>
            setNotificationsOpen((open) => !open)
          }
          onToggleTheme={toggleTheme}
          onToggleLanguage={toggleLanguage}
        />

      <main className="main-content">
        {section === "home" ? (
          <>
            <section className="hero">
              <div className="hero__backdrop" />
              <div className="hero__copy">
                <p className="eyebrow">BANDARBAN UNIVERSITY · COMMUNITY</p>
                <h1><span>BU</span> <em>Blood Bank</em></h1>
                <h2>{t("tagline")}</h2>
                <p className="hero__description">{t("intro")}</p>
                <div className="hero__buttons">
                  <button className="button button--red" onClick={() => setSection("donors")} type="button">
                    <Droplet size={16} fill="currentColor" /> {t("donate")} <ArrowRight size={16} />
                  </button>
                  <button className="button button--glass" onClick={() => setSection("profile")} type="button">
                    {t("learn")} <ArrowUpRight size={15} />
                  </button>
                </div>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="hero-art__orbit hero-art__orbit--one" />
                <div className="hero-art__orbit hero-art__orbit--two" />
                <div className="hero-art__drop"><Droplet size={150} fill="url(#drop-gradient)" stroke="url(#drop-stroke)" strokeWidth={1.5} /></div>
                <svg className="hero-art__pulse" viewBox="0 0 170 42" fill="none">
                  <path d="M1 22h42l9-5 8 10 12-22 12 32 12-20 8 5h65" />
                </svg>
                <div className="hero-art__base" />
              </div>
              <svg className="sr-only" aria-hidden="true">
                <defs>
                  <linearGradient id="drop-gradient" x1="0" x2="1" y1="0" y2="1">
                    <stop stopColor="#ff737b" />
                    <stop offset=".48" stopColor="#ed1324" />
                    <stop offset="1" stopColor="#7d0715" />
                  </linearGradient>
                  <linearGradient id="drop-stroke" x1="0" x2="1">
                    <stop stopColor="#ffb5a6" />
                    <stop offset="1" stopColor="#ff182e" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="hero-stats">
                <div className="hero-stat"><span className="hero-stat__icon hero-stat__icon--red"><Droplet size={23} fill="currentColor" /></span><span><strong>—</strong><small>{t("totalDonors")}</small></span></div>
                <div className="hero-stat"><span className="hero-stat__icon hero-stat__icon--pulse"><HeartPulse size={23} /></span><span><strong>—</strong><small>{t("unitsDonated")}</small></span></div>
                <div className="hero-stat"><span className="hero-stat__icon hero-stat__icon--green"><UsersRound size={23} fill="currentColor" /></span><span><strong>—</strong><small>{t("livesImpacted")}</small></span></div>
              </div>
              <span className="hero-stats__notice">{t("noLiveStats")}</span>
            </section>

            <section className="quick-actions" aria-label="Quick actions">
              {[
                { label: "quickFind", icon: Search, target: "donors" as Section },
                { label: "quickRequest", icon: HeartPulse, target: "requests" as Section },
                { label: "quickEvents", icon: CalendarDays, target: "events" as Section },
                { label: "achievements", icon: Trophy, target: "profile" as Section },
                { label: "gallery", icon: ImageIcon, target: "stories" as Section },
                { label: "donorMap", icon: MapPin, target: "donors" as Section },
              ].map(({ label, icon: Icon, target }) => (
                <button className="quick-action" key={label} onClick={() => setSection(target)} type="button">
                  <span className="quick-action__icon"><Icon size={21} /></span>
                  <span>{t(label as CopyKey)}</span>
                  <ArrowRight className="quick-action__arrow" size={16} />
                </button>
              ))}
            </section>
          </>
        ) : (
          <section className="page-heading">
            <div>
              <p className="eyebrow">BU BLOOD BANK · BANDARBAN UNIVERSITY</p>
              <h1>{t(titleKey[section])}</h1>
              <p>{t(subtitleKey[section])}</p>
            </div>
            {section === "requests" && (
              <button className="button button--red" disabled={!content.canSubmit} onClick={() => setModal("request")} type="button"><Plus size={17} /> {t("quickRequest")}</button>
            )}
          </section>
        )}

        {section === "home" && (
          <div className="dashboard-grid">
            <aside className="left-column">
              <div className="urgent-card">
                <div className="urgent-card__top"><strong><Zap size={19} fill="currentColor" /> {t("emergency")}</strong></div>
                <div className="urgent-card__details">
                  {urgentRequest
                    ? <div><strong>{urgentRequest.blood_group} · {urgentRequest.units} {t("units")}</strong><p>{urgentRequest.hospital} · {urgentRequest.location}</p><small>{urgentRequest.interested_donor_count} {t("responses")}</small></div>
                    : <EmptyState title={t("noRequests")} description={t("requestsIntro")} />}
                </div>
                <Link className="button button--white" href={urgentRequest ? `/blood-requests/${urgentRequest.id}` : "/blood-requests"}>{t("viewDetails")} <ArrowRight size={15} /></Link>
                <Droplet className="urgent-card__watermark" size={94} fill="currentColor" />
              </div>

              <div className="event-card">
                <div className="event-card__header">
                  <h3><CalendarDays size={16} /> {t("upcoming")}</h3>
                  <button onClick={() => setSection("events")} type="button">{t("viewAll")} <ArrowRight size={14} /></button>
                </div>
                <div className="event-card__image" aria-hidden="true" />
                <div className="event-card__content">
                  <EmptyState title={t("noEvents")} />
                </div>
              </div>
            </aside>

            <section className="feed-column" id="community">
              <div className="feed-toolbar">
                <div className="feed-filters" role="tablist" aria-label={t("community")}>
                  {["All", "donation", "awareness", "announcement"].map((item) => {
                    const selected = item === feedFilter;
                    const label = item === "All" ? t("all") : t(item as CopyKey);
                    return (
                      <button
                        aria-selected={selected}
                        className={selected ? "feed-filter feed-filter--active" : "feed-filter"}
                        key={item}
                        role="tab"
                        onClick={() => setFeedFilter(item as typeof feedFilter)}
                        type="button"
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <button className="create-post-button" disabled={!content.canSubmit} onClick={() => setModal("post")} type="button"><Plus size={15} /> {t("createPost")}</button>
              </div>
              <div className="post-list">
                {visiblePosts.length ? visiblePosts.map((post) => (
                  <CommunityPostCard
                    key={post.id}
                    post={post}
                    kindLabel={t(post.kind)}
                    authorLabel={t("communityMember")}
                    dateLocale={locale === "bn" ? "bn-BD" : "en"}
                    pendingLabel={t("pending")}
                    pendingNotice={t("postReview")}
                    showPendingNotice={post.author_id === content.currentUserId}
                  />
                )) : <EmptyState title={t("noPosts")} description={t("storiesIntro")} />}
              </div>
            </section>

            <aside className="right-column">
              <section className="profile-card">
                <div className="profile-card__heading"><h2>{t("profileTitle")}</h2><button onClick={() => setSection("profile")} type="button">{t("viewProfile")} <ArrowRight size={14} /></button></div>
                <div className="profile-card__identity">
                  <div className="avatar avatar--profile">BU</div>
                  <div><strong>{t("guest")}</strong><span>{t("accountPlaceholder")}</span></div>
                </div>
                <EmptyState title={t("noProfile")} />
              </section>
              <section className="donate-banner">
                <div><strong>{t("bannerHeadline")}</strong><em>{t("bannerSubhead")}</em></div>
                <HeartPulse size={49} />
                <button aria-label={t("donate")} onClick={() => setSection("donors")} type="button"><ArrowDownRight size={19} /></button>
              </section>
              <section className="safety-card">
                <ShieldCheck size={17} />
                <p>{t("donorSafety")}</p>
              </section>
            </aside>
          </div>
        )}

        {section === "requests" && (
          <section className="page-panel" id="requests">
            <div className="page-panel__toolbar">
              <div className="group-filters">
                {groups.map((group) => (
                  <button
                    aria-pressed={group === selectedGroup}
                    className={group === selectedGroup ? "group-filter group-filter--active" : "group-filter"}
                    key={group}
                    onClick={() => setSelectedGroup(group)}
                    type="button"
                  >
                    {group === "All" ? t("all") : group}
                  </button>
                ))}
                <Link className="button button--outline" href="/blood-requests">View all requests</Link>
                <Link className="button button--outline" href="/blood-requests/mine">My requests</Link>
              </div>
            </div>
            <div className="request-grid">
              {visibleRequests.length ? visibleRequests.map((request) => (
                <article className={`request-card${request.is_urgent ? " request-card--urgent" : ""}`} key={request.id}>
                  <div className="request-card__top">
                    <span className="blood-group">{request.blood_group}</span>
                    <span className={request.urgency !== "normal" ? "status-pill status-pill--urgent" : "status-pill"}>
                      {request.urgency}
                    </span>
                  </div>
                  <h3>{request.hospital}</h3>
                  <p><MapPin size={13} /> {request.location} · {request.units} {t("units")}</p>
                  <div className="request-card__footer">
                    <span>{t("neededBy")}: {new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", { dateStyle: "short", timeStyle: "short" }).format(new Date(request.needed_by))}</span>
                    <span>{request.interested_donor_count} {t("responses")}</span>
                    <Link href={`/blood-requests/${request.id}`}>{t("viewDetails")}</Link>
                    {request.requester_id === content.currentUserId && (
                      <Link href="/blood-requests/mine">Track</Link>
                    )}
                    {request.requester_id === content.currentUserId && (
                      <button className="text-button" disabled={isClosingRequest} onClick={() => closeRequest(request.id)} type="button">{t("closeRequest")}</button>
                    )}
                  </div>
                </article>
              )) : <EmptyState title={t("noRequests")} description={content.connected ? t("requestsIntro") : t("backendUnavailable")} />}
            </div>
            <p className="safety-note"><Info size={16} /> {t("donorSafety")}</p>
          </section>
        )}

        {section === "donors" && (
          <section className="page-panel">
            <div className="directory-controls">
              <label>
                <span>{t("bloodGroup")}</span>
                <select
                  aria-label={t("bloodGroup")}
                  onChange={(event) => setSelectedDonorGroup(event.target.value)}
                  value={selectedDonorGroup}
                >
                  <option value="All">{t("groupFilter")}</option>
                  {groups.slice(1).map((group) => <option key={group} value={group}>{group}</option>)}
                </select>
              </label>
              <label>
                <span>{t("department")}</span>
                <select
                  aria-label={t("department")}
                  onChange={(event) => setSelectedDepartment(event.target.value)}
                  value={selectedDepartment}
                >
                  <option value="All">{t("allDepartments")}</option>
                  {donorDepartments.map((department) => <option key={department} value={department}>{department}</option>)}
                </select>
              </label>
              <label className="availability-switch">
                <input
                  aria-label={t("availability")}
                  checked={availableDonorsOnly}
                  onChange={(event) => setAvailableDonorsOnly(event.target.checked)}
                  type="checkbox"
                />
                <span className="switch-track" />
                <span>{t("availability")}</span>
              </label>
              <span className="privacy-hint"><ShieldCheck size={15} /> {t("noPhone")}</span>
            </div>
            {visibleDonors.length ? (
              <div className="donor-grid">
                {visibleDonors.map((donor) => (
                  <article className="donor-card" key={donor.id}>
                    <div className="avatar avatar--profile">BU</div>
                    <div className="donor-card__details">
                      <strong>{donor.full_name}</strong>
                      <span>{donor.department} · {donor.program}</span>
                      <small>
                        <span className={`availability-dot${donor.availability_status === "available" ? "" : " availability-dot--off"}`} />
                        {donor.availability_status === "available" ? t("available") : t("unavailable")}
                      </small>
                      <small>{t("lastVerifiedDonation")}: {donor.last_donation_date ?? "—"}</small>
                    </div>
                    <span className="blood-group">{donor.blood_group}</span>
                    <Link className="button button--outline" href={`/donors/${encodeURIComponent(donor.id)}`}>
                      {t("viewDonorProfile")}
                    </Link>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                title={query || selectedDonorGroup !== "All" || selectedDepartment !== "All" || availableDonorsOnly
                  ? t("noResults")
                  : t("noDonors")}
                description={content.connected ? t("donorsIntro") : t("backendUnavailable")}
              />
            )}
            <p className="safety-note"><ShieldCheck size={16} /> {t("donorSafety")}</p>
          </section>
        )}

        {section === "events" && (
          <section className="page-panel">
            <EmptyState title={t("noEvents")} description={t("eventsIntro")} />
          </section>
        )}

        {section === "stories" && (
          <section className="story-feed">
            {content.posts.length ? content.posts.map((post) => (
              <CommunityPostCard
                key={post.id}
                post={post}
                kindLabel={t(post.kind)}
                authorLabel={t("communityMember")}
                dateLocale={locale === "bn" ? "bn-BD" : "en"}
                pendingLabel={t("pending")}
                pendingNotice={t("postReview")}
                showPendingNotice={post.author_id === content.currentUserId}
              />
            )) : <EmptyState title={t("noPosts")} description={content.connected ? t("storiesIntro") : t("backendUnavailable")} />}
          </section>
        )}

        {section === "profile" && (
          <section className="profile-page">
            <div className="profile-cover" />
            <div className="profile-page__body">
              <div className="profile-page__identity">
                <div className="avatar avatar--large">BU</div>
                <div>
                  <h2>{t("guest")}</h2>
                  <p>{t("accountPlaceholder")}</p>
                </div>
              </div>
              <EmptyState title={t("noProfile")} description={t("profileIntro")} />
            </div>
          </section>
        )}

        <footer className="page-footer"><span>{t("demo")}</span><span>BU Blood Bank <span aria-hidden="true">·</span> Bandarban University</span></footer>
      </main>

      <MobileNavigation
        items={navItems.slice(0, 5).map(({ key, label, icon }) => ({
          key,
          label: t(label),
          icon,
        }))}
        activeSection={section}
        label="Mobile navigation"
        onNavigate={setSection}
      />

      {modal === "request" && (
        <RequestDialog
          onClose={() => setModal(null)}
          onCreated={() => {
            setModal(null);
            showToast(t("submitSuccess"));
            router.refresh();
          }}
        />
      )}
      {modal === "post" && (
        <PostDialog
          copy={{
            heading: t("postTitle"),
            postType: t("postType"),
            awareness: t("awareness"),
            donation: t("donation"),
            announcement: t("announcement"),
            details: t("details"),
            placeholder: t("postPlaceholder"),
            submitNotice: t("backendUnavailable"),
            submit: t("validatePost"),
            close: t("close"),
            invalid: t("invalidField"),
            submitting: t("submitting"),
            errors: {
              not_configured: t("errorNotConfigured"),
              not_signed_in: t("errorNotSignedIn"),
              email_unverified: t("errorEmailUnverified"),
              membership_not_approved: t("errorMembership"),
              save_failed: t("errorSaveFailed"),
              not_found: t("errorNotFound"),
            },
            success: t("submitSuccess"),
          }}
          onClose={() => setModal(null)}
          onCreated={() => {
            setModal(null);
            showToast(t("submitSuccess"));
            router.refresh();
          }}
        />
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
      </motion.div>
    </MotionConfig>
  );
}
