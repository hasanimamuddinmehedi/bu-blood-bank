function event(titleEn, titleBn, bodyEn, bodyBn, statusEn, statusBn, tone = "green") {
  return {
    title: { en: titleEn, bn: titleBn },
    body: { en: bodyEn, bn: bodyBn },
    status: { en: statusEn, bn: statusBn },
    tone,
  };
}

const notificationTemplates = {
  membership: {
    fallbackTitle: { en: "Membership update", bn: "সদস্যতার হালনাগাদ" },
    fallbackBody: {
      en: "A membership-related notification is available. Sign in to review your membership information.",
      bn: "সদস্যতা-সংক্রান্ত একটি বিজ্ঞপ্তি এসেছে। সদস্যতার তথ্য দেখতে সাইন ইন করুন।",
    },
    fallbackStatus: { en: "Membership update", bn: "সদস্যতার হালনাগাদ" },
    events: {
      "Membership application received": event(
        "Membership application received",
        "সদস্যতার আবেদন জমা হয়েছে",
        "Your membership application was received and is awaiting review. Email verification does not guarantee membership approval.",
        "আপনার সদস্যতার আবেদন গ্রহণ করা হয়েছে এবং পর্যালোচনার অপেক্ষায় রয়েছে। ইমেইল যাচাই সদস্যপদ অনুমোদনের নিশ্চয়তা দেয় না।",
        "Pending review",
        "পর্যালোচনাধীন",
      ),
      "Membership approved": event(
        "Membership approved",
        "সদস্যপদ অনুমোদিত হয়েছে",
        "Your membership application has been approved. Sign in to access member features.",
        "আপনার সদস্যতার আবেদন অনুমোদিত হয়েছে। সদস্যদের সুবিধা ব্যবহার করতে সাইন ইন করুন।",
        "Approved",
        "অনুমোদিত",
      ),
      "Membership rejected": event(
        "Membership application not approved",
        "সদস্যতার আবেদন অনুমোদিত হয়নি",
        "Your membership application was not approved. Sign in to review your current membership status. Private review notes are not included in this email.",
        "আপনার সদস্যতার আবেদন অনুমোদিত হয়নি। বর্তমান সদস্যতার অবস্থা দেখতে সাইন ইন করুন। ব্যক্তিগত পর্যালোচনা নোট এই ইমেইলে অন্তর্ভুক্ত নয়।",
        "Not approved",
        "অনুমোদিত নয়",
        "crimson",
      ),
      "Membership suspended": event(
        "Membership suspended",
        "সদস্যপদ স্থগিত করা হয়েছে",
        "Your membership has been suspended. Sign in to review your current membership status. Private review notes are not included in this email.",
        "আপনার সদস্যপদ স্থগিত করা হয়েছে। বর্তমান সদস্যতার অবস্থা দেখতে সাইন ইন করুন। ব্যক্তিগত পর্যালোচনা নোট এই ইমেইলে অন্তর্ভুক্ত নয়।",
        "Suspended",
        "স্থগিত",
        "crimson",
      ),
      "Membership restored": event(
        "Membership restored",
        "সদস্যপদ পুনর্বহাল হয়েছে",
        "Your membership has been restored. Sign in to continue using member features.",
        "আপনার সদস্যপদ পুনর্বহাল করা হয়েছে। সদস্যদের সুবিধা ব্যবহার করতে সাইন ইন করুন।",
        "Restored",
        "পুনর্বহাল",
      ),
      "Membership status updated": event(
        "Membership status updated",
        "সদস্যতার অবস্থা হালনাগাদ হয়েছে",
        "Your membership status has changed. Sign in to review the current status.",
        "আপনার সদস্যতার অবস্থা পরিবর্তিত হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন।",
        "Status updated",
        "অবস্থা হালনাগাদ",
      ),
    },
  },
  request: {
    fallbackTitle: { en: "Blood request update", bn: "রক্তের অনুরোধের হালনাগাদ" },
    fallbackBody: {
      en: "A blood-request notification is available. Sign in to review its current status. A preliminary match is not a medical compatibility or donation-eligibility decision.",
      bn: "রক্তের অনুরোধ-সংক্রান্ত একটি বিজ্ঞপ্তি এসেছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন। প্রাথমিক মিল চিকিৎসাগত সামঞ্জস্য বা রক্তদানের যোগ্যতা নিশ্চিত করে না।",
    },
    fallbackStatus: { en: "Request update", bn: "অনুরোধের হালনাগাদ" },
    events: {
      "Blood request submitted": event(
        "Blood request submitted",
        "রক্তের অনুরোধ জমা হয়েছে",
        "Your blood request was received. Sign in to review its current status and any next steps.",
        "আপনার রক্তের অনুরোধ গ্রহণ করা হয়েছে। বর্তমান অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন।",
        "Received",
        "গৃহীত",
      ),
      "New blood request awaiting review": event(
        "Blood request awaiting review",
        "নতুন রক্তের অনুরোধ পর্যালোচনার অপেক্ষায়",
        "A blood request is waiting for administrator review. Sign in to open the review queue. Requester and patient details are not included in this email.",
        "একটি রক্তের অনুরোধ প্রশাসকের পর্যালোচনার অপেক্ষায় রয়েছে। পর্যালোচনা তালিকা দেখতে সাইন ইন করুন। অনুরোধকারী ও রোগীর তথ্য এই ইমেইলে অন্তর্ভুক্ত নয়।",
        "Review needed",
        "পর্যালোচনা প্রয়োজন",
      ),
      "Blood request approved": event(
        "Blood request approved",
        "রক্তের অনুরোধ অনুমোদিত হয়েছে",
        "Your blood request was approved. Sign in to review its current status and coordination details.",
        "আপনার রক্তের অনুরোধ অনুমোদিত হয়েছে। বর্তমান অবস্থা ও সমন্বয়ের তথ্য দেখতে সাইন ইন করুন।",
        "Approved",
        "অনুমোদিত",
      ),
      "Blood request not approved": event(
        "Blood request not approved",
        "রক্তের অনুরোধ অনুমোদিত হয়নি",
        "Your blood request was not approved. Sign in to review the current status and any next steps.",
        "আপনার রক্তের অনুরোধ অনুমোদিত হয়নি। বর্তমান অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন।",
        "Not approved",
        "অনুমোদিত নয়",
        "crimson",
      ),
      "Blood request fulfilled": event(
        "Blood request fulfilled",
        "রক্তের অনুরোধ পূরণ হয়েছে",
        "The blood request has been marked as fulfilled. Sign in to review the record.",
        "রক্তের অনুরোধটি পূরণ হয়েছে বলে চিহ্নিত করা হয়েছে। রেকর্ড দেখতে সাইন ইন করুন।",
        "Fulfilled",
        "পূরণ হয়েছে",
      ),
      "Blood request cancelled": event(
        "Blood request cancelled",
        "রক্তের অনুরোধ বাতিল হয়েছে",
        "The blood request has been cancelled. Sign in to review its current status.",
        "রক্তের অনুরোধটি বাতিল করা হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন।",
        "Cancelled",
        "বাতিল",
        "crimson",
      ),
      "Blood request expired": event(
        "Blood request expired",
        "রক্তের অনুরোধের সময় শেষ হয়েছে",
        "The blood request has expired. Sign in to review its final status.",
        "রক্তের অনুরোধের সময় শেষ হয়েছে। চূড়ান্ত অবস্থা দেখতে সাইন ইন করুন।",
        "Expired",
        "মেয়াদ শেষ",
        "crimson",
      ),
      "Blood request status changed": event(
        "Blood request status updated",
        "রক্তের অনুরোধের অবস্থা হালনাগাদ হয়েছে",
        "The status of a blood request has changed. Sign in to review the current status.",
        "রক্তের অনুরোধের অবস্থা পরিবর্তিত হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন।",
        "Status updated",
        "অবস্থা হালনাগাদ",
      ),
      "Critical blood request": event(
        "Critical blood request",
        "অত্যন্ত জরুরি রক্তের অনুরোধ",
        "A critical blood request is available. Sign in to review details. A preliminary match does not establish medical compatibility or donor eligibility.",
        "অত্যন্ত জরুরি রক্তের একটি অনুরোধ রয়েছে। বিস্তারিত দেখতে সাইন ইন করুন। প্রাথমিক মিল চিকিৎসাগত সামঞ্জস্য বা দাতার যোগ্যতা নিশ্চিত করে না।",
        "Critical",
        "অত্যন্ত জরুরি",
        "crimson",
      ),
      "Urgent blood request": event(
        "Urgent blood request",
        "জরুরি রক্তের অনুরোধ",
        "An urgent blood request is available. Sign in to review details. A preliminary match does not establish medical compatibility or donor eligibility.",
        "জরুরি রক্তের একটি অনুরোধ রয়েছে। বিস্তারিত দেখতে সাইন ইন করুন। প্রাথমিক মিল চিকিৎসাগত সামঞ্জস্য বা দাতার যোগ্যতা নিশ্চিত করে না।",
        "Urgent",
        "জরুরি",
        "crimson",
      ),
      "Blood request near your preferred location": event(
        "Nearby blood request",
        "আপনার পছন্দের এলাকার রক্তের অনুরোধ",
        "A blood request may be near your preferred area. Sign in to review it; this email does not include location or requester details.",
        "আপনার পছন্দের এলাকার কাছাকাছি একটি রক্তের অনুরোধ থাকতে পারে। দেখতে সাইন ইন করুন; এই ইমেইলে অবস্থান বা অনুরোধকারীর তথ্য নেই।",
        "Nearby",
        "কাছাকাছি",
      ),
      "Donor response received": event(
        "Donor response received",
        "দাতার সাড়া পাওয়া গেছে",
        "A donor has responded to the blood request. Sign in to review the response and coordinate safely.",
        "রক্তের অনুরোধে একজন দাতা সাড়া দিয়েছেন। সাড়া দেখতে এবং নিরাপদে সমন্বয় করতে সাইন ইন করুন।",
        "Response received",
        "সাড়া পাওয়া গেছে",
      ),
      "Request assigned to you": event(
        "Request assigned to you",
        "আপনাকে অনুরোধটি বরাদ্দ করা হয়েছে",
        "A blood request has been assigned to you for moderation. Sign in to review the request.",
        "মডারেশনের জন্য একটি রক্তের অনুরোধ আপনাকে বরাদ্দ করা হয়েছে। অনুরোধটি দেখতে সাইন ইন করুন।",
        "Assigned",
        "বরাদ্দ হয়েছে",
      ),
      "Moderator assigned to your request": event(
        "Moderator assigned to your request",
        "আপনার অনুরোধে মডারেটর বরাদ্দ হয়েছে",
        "A moderator has been assigned to your blood request. Sign in to review its status.",
        "আপনার রক্তের অনুরোধে একজন মডারেটর বরাদ্দ হয়েছেন। অবস্থা দেখতে সাইন ইন করুন।",
        "Assigned",
        "বরাদ্দ হয়েছে",
      ),
      "Moderator accepted your request": event(
        "Moderator accepted your request",
        "মডারেটর আপনার অনুরোধ গ্রহণ করেছেন",
        "The assigned moderator has accepted your blood request. Sign in to review its status.",
        "বরাদ্দকৃত মডারেটর আপনার রক্তের অনুরোধ গ্রহণ করেছেন। অবস্থা দেখতে সাইন ইন করুন।",
        "Accepted",
        "গৃহীত",
      ),
    },
  },
  donation: {
    fallbackTitle: { en: "Donation record update", bn: "রক্তদানের তথ্যের হালনাগাদ" },
    fallbackBody: {
      en: "A donation-record notification is available. Sign in to review its status and any next steps.",
      bn: "রক্তদানের তথ্য-সংক্রান্ত একটি বিজ্ঞপ্তি এসেছে। অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন।",
    },
    fallbackStatus: { en: "Donation update", bn: "রক্তদানের হালনাগাদ" },
    events: {
      "Donation received": event(
        "Donation record received",
        "রক্তদানের তথ্য জমা হয়েছে",
        "Your donation record was received and is awaiting verification. Submission does not mean the record has been approved.",
        "আপনার রক্তদানের তথ্য গ্রহণ করা হয়েছে এবং যাচাইয়ের অপেক্ষায় রয়েছে। জমা দেওয়া মানেই তথ্য অনুমোদিত নয়।",
        "Verification pending",
        "যাচাই অপেক্ষমাণ",
      ),
      "New donation awaiting verification": event(
        "Donation awaiting verification",
        "নতুন রক্তদানের তথ্য যাচাইয়ের অপেক্ষায়",
        "A donation record is waiting for administrator verification. Sign in to open the review queue. Member and hospital details are not included.",
        "একটি রক্তদানের তথ্য প্রশাসকের যাচাইয়ের অপেক্ষায় রয়েছে। পর্যালোচনা তালিকা দেখতে সাইন ইন করুন। সদস্য ও হাসপাতালের তথ্য অন্তর্ভুক্ত নয়।",
        "Verification needed",
        "যাচাই প্রয়োজন",
      ),
      "Donation approved": event(
        "Donation record approved",
        "রক্তদানের তথ্য অনুমোদিত হয়েছে",
        "Your donation record has been verified. Sign in to review the updated record.",
        "আপনার রক্তদানের তথ্য যাচাই করা হয়েছে। হালনাগাদ রেকর্ড দেখতে সাইন ইন করুন।",
        "Verified",
        "যাচাইকৃত",
      ),
      "Donation not approved": event(
        "Donation record not approved",
        "রক্তদানের তথ্য অনুমোদিত হয়নি",
        "Your donation record was not approved. Sign in to review its status and any next steps.",
        "আপনার রক্তদানের তথ্য অনুমোদিত হয়নি। অবস্থা ও পরবর্তী করণীয় দেখতে সাইন ইন করুন।",
        "Not approved",
        "অনুমোদিত নয়",
        "crimson",
      ),
    },
  },
  campaign: {
    fallbackTitle: { en: "Community update", bn: "কমিউনিটি হালনাগাদ" },
    fallbackBody: {
      en: "A community notification is available. Sign in to BU Blood Bank to review it.",
      bn: "কমিউনিটি-সংক্রান্ত একটি বিজ্ঞপ্তি এসেছে। এটি দেখতে BU Blood Bank-এ সাইন ইন করুন।",
    },
    fallbackStatus: { en: "Community update", bn: "কমিউনিটি হালনাগাদ" },
    events: {},
  },
  system: {
    fallbackTitle: { en: "BU Blood Bank notice", bn: "BU Blood Bank-এর বিজ্ঞপ্তি" },
    fallbackBody: {
      en: "A BU Blood Bank notification is available. Sign in to review it.",
      bn: "BU Blood Bank-এ একটি বিজ্ঞপ্তি এসেছে। এটি দেখতে সাইন ইন করুন।",
    },
    fallbackStatus: { en: "System update", bn: "সিস্টেম হালনাগাদ" },
    events: {
      "Post approved": event(
        "Post approved",
        "পোস্ট অনুমোদিত হয়েছে",
        "Your community post has been approved. Sign in to review it.",
        "আপনার কমিউনিটি পোস্ট অনুমোদিত হয়েছে। দেখতে সাইন ইন করুন।",
        "Approved",
        "অনুমোদিত",
      ),
      "Post not approved": event(
        "Post not approved",
        "পোস্ট অনুমোদিত হয়নি",
        "Your community post was not approved. Sign in to review its status.",
        "আপনার কমিউনিটি পোস্ট অনুমোদিত হয়নি। অবস্থা দেখতে সাইন ইন করুন।",
        "Not approved",
        "অনুমোদিত নয়",
        "crimson",
      ),
    },
  },
};

export function getNotificationTemplate(type, title, locale) {
  const category = typeof type === "string" && Object.hasOwn(notificationTemplates, type)
    ? notificationTemplates[type]
    : null;
  if (!category) return null;

  const language = locale === "bn" ? "bn" : "en";
  const knownEvent = typeof title === "string"
    && Object.hasOwn(category.events, title)
    ? category.events[title]
    : null;
  return {
    title: knownEvent?.title[language] ?? category.fallbackTitle[language],
    body: knownEvent?.body[language] ?? category.fallbackBody[language],
    statusLabel: knownEvent?.status[language] ?? category.fallbackStatus[language],
    tone: knownEvent?.tone ?? "green",
  };
}

export const notificationTypes = Object.freeze(
  Object.keys(notificationTemplates),
);
