type NotificationType = "membership" | "donation" | "request" | "campaign" | "system";

const translatedTitles: Record<string, string> = {
  "Membership application received": "সদস্যতার আবেদন জমা হয়েছে",
  "Membership approved": "সদস্যপদ অনুমোদিত হয়েছে",
  "Membership rejected": "সদস্যপদ অনুমোদিত হয়নি",
  "Membership suspended": "সদস্যপদ স্থগিত করা হয়েছে",
  "Membership restored": "সদস্যপদ পুনর্বহাল হয়েছে",
  "Membership status updated": "সদস্যতার অবস্থা হালনাগাদ হয়েছে",
  "New membership application": "নতুন সদস্যতার আবেদন",
  "Donation received": "রক্তদানের তথ্য জমা হয়েছে",
  "Donation approved": "রক্তদানের তথ্য অনুমোদিত হয়েছে",
  "Donation not approved": "রক্তদানের তথ্য অনুমোদিত হয়নি",
  "Donation review note added": "রক্তদানের পর্যালোচনা নোট যোগ হয়েছে",
  "New donation awaiting verification": "নতুন রক্তদান যাচাইয়ের অপেক্ষায়",
  "Blood request submitted": "রক্তের অনুরোধ জমা হয়েছে",
  "New blood request awaiting review": "নতুন রক্তের অনুরোধ পর্যালোচনার অপেক্ষায়",
  "Blood request approved": "রক্তের অনুরোধ অনুমোদিত হয়েছে",
  "Blood request not approved": "রক্তের অনুরোধ অনুমোদিত হয়নি",
  "Donor response received": "দাতার সাড়া পাওয়া গেছে",
  "Blood request fulfilled": "রক্তের অনুরোধ পূরণ হয়েছে",
  "Blood request cancelled": "রক্তের অনুরোধ বাতিল হয়েছে",
  "Blood request expired": "রক্তের অনুরোধের সময় শেষ হয়েছে",
  "Blood request status changed": "রক্তের অনুরোধের অবস্থা হালনাগাদ হয়েছে",
  "Critical blood request": "জরুরি রক্তের অনুরোধ",
  "Urgent blood request": "জরুরি রক্তের অনুরোধ",
  "Blood request near your preferred location": "আপনার পছন্দের এলাকার রক্তের অনুরোধ",
  "Request assigned to you": "আপনাকে অনুরোধটি বরাদ্দ করা হয়েছে",
  "Moderator assigned to your request": "আপনার অনুরোধে মডারেটর বরাদ্দ হয়েছে",
  "Moderator accepted your request": "মডারেটর আপনার অনুরোধ গ্রহণ করেছেন",
  "Post approved": "পোস্ট অনুমোদিত হয়েছে",
  "Post not approved": "পোস্ট অনুমোদিত হয়নি",
  "Important administrative activity": "গুরুত্বপূর্ণ প্রশাসনিক কার্যক্রম",
};

const translatedMessages: Record<NotificationType, string> = {
  membership: "আপনার সদস্যতার অবস্থা দেখতে BU Blood Bank-এ সাইন ইন করুন।",
  donation: "আপনার রক্তদানের যাচাইয়ের অগ্রগতি দেখতে অ্যাকাউন্টে সাইন ইন করুন।",
  request: "বিস্তারিত ও সমন্বয়ের তথ্য দেখতে BU Blood Bank-এ সাইন ইন করুন।",
  campaign: "কমিউনিটি কার্যক্রম দেখতে BU Blood Bank-এ সাইন ইন করুন।",
  system: "BU Blood Bank-এ নতুন কার্যক্রম হয়েছে।",
};

export function getNotificationBengaliCopy(
  type: NotificationType,
  title: string,
  messageBn?: string | null,
) {
  return {
    titleBn: translatedTitles[title] ?? title,
    messageBn: messageBn ?? translatedMessages[type],
  };
}

export function getBloodRequestMatchMessageBn(request: {
  bloodGroup: string;
  units: number;
  hospital: string;
  location: string;
  neededBy: { toDate(): Date };
}) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(request.neededBy.toDate());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const neededBy = `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}`;
  return `${request.bloodGroup} রক্তের প্রয়োজন · ${request.units} ইউনিট · ${request.hospital}, ${request.location} · প্রয়োজন ${neededBy} (বাংলাদেশ সময়)। এটি কেবল প্রাথমিক মিল; চিকিৎসাগত সামঞ্জস্য বা দানের যোগ্যতা নিশ্চিত করে না।`;
}
