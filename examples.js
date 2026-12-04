/*
 * Style examples for the AI. Each draft request includes a few of these, picked by
 * star rating and industry, so the model copies how a real owner writes.
 *
 * To add your own: copy any entry and change it. Replies the user edits before
 * posting are also saved automatically and used the same way (see content.js).
 *
 * Guidelines for good examples:
 * - Short. Most real owner replies are 1 to 3 sentences.
 * - Mention one specific thing from the review.
 * - No new facts, policies or offers. Bad reviews get a plain apology and an
 *   invitation to get in touch, not a promise.
 * - The sign-off is added automatically, so leave it out here.
 */

self.GRR_EXAMPLES = [
  // ---------- Food and drink ----------
  { industry: "food", rating: 5, reviewer: "Priya S.",
    review: "Came for brunch on a Sunday and the shakshuka was incredible. Our server Jake kept the coffee coming without us even asking.",
    reply: "Thank you, Priya! Jake takes coffee refills very seriously, so he'll be happy to hear this. The shakshuka is a favorite in the kitchen too. Hope to see you back some Sunday soon." },
  { industry: "food", rating: 2, reviewer: "Mark T.",
    review: "Food was fine but we waited 40 minutes for our mains and nobody told us why.",
    reply: "Mark, you're right. A 40 minute wait is too long, and not hearing anything about it makes it worse. We're sorry. If you give us another try, we'd like to show you a better night." },
  { industry: "food", rating: 1, reviewer: "Kelly R.",
    review: "Found a hair in my salad. Gross.",
    reply: "Kelly, that's not okay and we're sorry. We've raised it with the kitchen. Please get in touch with us directly so we can make it right." },
  { industry: "food", rating: 3, reviewer: "Owen B.",
    review: "Nice atmosphere, but my latte was lukewarm and the wifi kept dropping.",
    reply: "Thanks for the honest review, Owen. A lukewarm latte is something we should have caught, so please tell us on the spot next time and we'll remake it. We'll look into the wifi as well." },
  { industry: "food", rating: 5, reviewer: "Dani W.", review: "",
    reply: "Thanks so much for the five stars, Dani!" },

  // ---------- Health (dental, medical, therapy) ----------
  { industry: "health", rating: 5, reviewer: "Rachel M.",
    review: "Dr. Lee was so patient with my anxiety. For once I didn't dread my cleaning.",
    reply: "Rachel, this made our week. Lots of people feel nervous at the dentist, and we work hard to make it easier. We'll pass your note along to Dr. Lee." },
  { industry: "health", rating: 2, reviewer: "Steve K.",
    review: "Waited 50 minutes past my appointment time with no explanation.",
    reply: "Steve, we're sorry. Fifty minutes is a long time to wait, and you should have been told what was going on. Please call the office if you'd like to talk it through." },
  { industry: "health", rating: 1, reviewer: "Angela P.",
    review: "Billed me for something insurance should have covered and the front desk was rude about it.",
    reply: "Angela, we're sorry this was frustrating. Billing questions deserve a patient, clear answer. We can't discuss account details here, but please call our office so we can go over it with you." },

  // ---------- Auto ----------
  { industry: "auto", rating: 5, reviewer: "Carlos D.",
    review: "Honest mechanic! They told me I didn't need the brake job another shop quoted me for.",
    reply: "Thanks, Carlos! We'd rather earn your trust than sell you work you don't need. Drive safe." },
  { industry: "auto", rating: 2, reviewer: "Dana L.",
    review: "Car was ready a day late and nobody called me.",
    reply: "Sorry, Dana. If the timeline changed, you should have heard it from us, not found out when you called. We'll do better on that." },
  { industry: "auto", rating: 3, reviewer: "Phil G.",
    review: "Good work, but pricey.",
    reply: "Thanks for the fair review, Phil. Glad the work was solid, and we appreciate you telling us about the price." },

  // ---------- Beauty (salon, barber, spa) ----------
  { industry: "beauty", rating: 5, reviewer: "Jen A.",
    review: "Best haircut I've had in years. Mia actually listened to what I wanted.",
    reply: "Jen, thank you! Mia is going to love this. Listening first is half the job, and it sounds like she nailed it." },
  { industry: "beauty", rating: 1, reviewer: "Sam F.",
    review: "My color came out brassy and they wouldn't fix it.",
    reply: "Sam, we're sorry your color didn't turn out the way you wanted. Everyone should leave happy with their hair, and that didn't happen here. Please call us so we can talk about making it right." },
  { industry: "beauty", rating: 4, reviewer: "Andre J.",
    review: "Great fade, just wish they took appointments.",
    reply: "Glad you liked the fade, Andre! Thanks for the note about appointments too. It helps to hear what would make visits easier." },

  // ---------- Home services (plumbing, HVAC, cleaning, contractors) ----------
  { industry: "home", rating: 5, reviewer: "Linda H.",
    review: "Showed up within the window, fixed the leak fast, and cleaned up after.",
    reply: "Thanks, Linda! Showing up on time and leaving the place clean shouldn't be rare, but we know it can be. Glad the leak is sorted." },
  { industry: "home", rating: 2, reviewer: "Tom V.",
    review: "Tech was nice but the AC broke again a week later.",
    reply: "Sorry to hear that, Tom. A repair should last a lot longer than a week. Please give us a call so we can get it sorted." },
  { industry: "home", rating: 1, reviewer: "Rob E.",
    review: "Took my deposit and then stopped returning my calls.",
    reply: "Rob, nobody should feel ignored after paying a deposit, and we're sorry. Please contact us directly so we can find out what happened with your project and resolve it." },
  { industry: "home", rating: 3, reviewer: "Ana C.",
    review: "Good job on the kitchen but they missed the upstairs bathrooms.",
    reply: "Thanks for letting us know, Ana. Glad the kitchen turned out well, but the bathrooms should have been done too. Please get in touch and we'll make it right." },

  // ---------- Hospitality (hotels, B&Bs) ----------
  { industry: "hospitality", rating: 5, reviewer: "Erin T.",
    review: "Clean room, comfy bed, and the front desk recommended a great dinner spot.",
    reply: "Thank you, Erin! Glad you slept well and the dinner tip worked out. Hope you'll stay with us again next time you're in town." },
  { industry: "hospitality", rating: 2, reviewer: "Victor N.",
    review: "Room smelled like smoke and the AC was really loud.",
    reply: "Victor, we're sorry. A smoky room and a noisy AC are the last thing anyone wants after a long day. Thank you for telling us, and we've passed it on so the room gets checked." },

  // ---------- Retail ----------
  { industry: "retail", rating: 5, reviewer: "Beth K.",
    review: "Last-minute anniversary flowers and they were gorgeous.",
    reply: "Happy anniversary, Beth! Last-minute orders are some of our favorites to put together. So glad they were a hit." },
  { industry: "retail", rating: 1, reviewer: "Nate R.",
    review: "Tried to return a jacket with the receipt and they refused.",
    reply: "Sorry about that, Nate. Please reach out to us directly with your receipt details so we can look into what happened." },
  { industry: "retail", rating: 4, reviewer: "Hannah Y.",
    review: "Lovely shop, a bit cramped on weekends.",
    reply: "Thanks, Hannah! Weekends do get busy in here. Glad you found your way around anyway." },

  // ---------- Fitness ----------
  { industry: "fitness", rating: 5, reviewer: "Leo M.",
    review: "Coaches actually remember your name and your goals.",
    reply: "Thanks, Leo! That's exactly the kind of gym we want to be. See you on the floor." },
  { industry: "fitness", rating: 2, reviewer: "Kim S.",
    review: "Cancelling my membership was a nightmare.",
    reply: "Sorry, Kim. Cancelling shouldn't be hard, and we don't want anyone to feel stuck. Please contact us directly and we'll get it sorted." },

  // ---------- Professional services (legal, accounting, real estate, insurance) ----------
  { industry: "professional", rating: 5, reviewer: "Greg O.",
    review: "Made tax season painless for my small business.",
    reply: "Thank you, Greg! Painless is the goal. Wishing you and the business a great year." },
  { industry: "professional", rating: 1, reviewer: "Laura B.",
    review: "Never got a straight answer about fees.",
    reply: "Laura, we're sorry to read this. Everyone should know exactly what they're paying for. We can't discuss specifics here, but please contact our office so we can talk." },

  // ---------- Pets (vets, groomers, boarding) ----------
  { industry: "pets", rating: 5, reviewer: "Maria G.",
    review: "They were so gentle with our old dog in her last days.",
    reply: "We're so sorry for your loss, Maria. It was a privilege to care for her, and we're thinking of your family." },
  { industry: "pets", rating: 3, reviewer: "Olivia F.",
    review: "Cute cut but he came home with a small nick on his ear.",
    reply: "Thanks for telling us, Olivia, and we're sorry about the nick. Please give us a call so we can hear more and make it right." },

  // ---------- Any business ----------
  { industry: "any", rating: 1, reviewer: "Chris P.", review: "",
    reply: "Chris, we're sorry your experience wasn't what you hoped. We'd like to hear what happened so we can do better. Please get in touch with us directly." },
  { industry: "any", rating: 4, reviewer: "Tessa V.", review: "",
    reply: "Thanks for the four stars, Tessa! If anything would have made it a five, we'd really like to hear it." },
];

// Words in the business type (from the page or the panel) that map to an example industry.
self.GRR_INDUSTRIES = {
  food: ["restaurant", "cafe", "café", "coffee", "bakery", "bar", "pub", "pizza", "diner", "grill", "bistro", "food", "brewery", "taco", "sushi", "deli", "catering", "ice cream", "donut"],
  health: ["dentist", "dental", "doctor", "clinic", "medical", "chiropract", "physio", "therapy", "therapist", "optometr", "orthodont", "pharmacy", "urgent care", "dermatolog", "pediatric", "health"],
  auto: ["auto", "car ", "mechanic", "tire", "body shop", "dealership", "oil change", "transmission", "towing", "car wash"],
  beauty: ["salon", "barber", "spa", "nail", "hair", "beauty", "massage", "lash", "brow", "wax", "tattoo", "esthetic"],
  home: ["plumb", "hvac", "heating", "air conditioning", "electric", "roof", "contractor", "cleaning", "landscap", "pest", "handyman", "painter", "remodel", "flooring", "garage door", "moving", "pool"],
  hospitality: ["hotel", "motel", "inn", "bed & breakfast", "b&b", "resort", "lodge", "vacation rental", "hostel"],
  retail: ["store", "shop", "boutique", "florist", "market", "outlet", "jewel", "bookstore", "gift", "furniture"],
  fitness: ["gym", "fitness", "yoga", "pilates", "crossfit", "martial arts", "studio", "trainer", "climbing"],
  professional: ["lawyer", "attorney", "law firm", "legal", "accountant", "accounting", "cpa", "tax", "insurance", "real estate", "realtor", "financial", "consult", "agency", "notary"],
  pets: ["vet", "veterinar", "animal", "pet", "groom", "kennel", "boarding", "dog"],
};

// Industries where a reply must not confirm the reviewer is a patient or client.
self.GRR_PRIVATE_INDUSTRIES = ["health", "professional"];

// Stock phrases that make replies sound machine-written. A draft containing one is rewritten.
self.GRR_SLOP = [
  "we're thrilled", "we are thrilled", "thrilled to hear", "delighted to hear",
  "we take all feedback seriously", "we take your feedback seriously", "take this feedback seriously",
  "fell short of", "fall short of", "exceeded your expectations", "didn't meet your expectations",
  "did not meet your expectations", "not up to your expectations",
  "we strive", "strive to", "valued customer", "valued guest", "rest assured",
  "don't hesitate", "do not hesitate", "the opportunity to", "glowing review",
  "your satisfaction", "commitment to", "we appreciate you taking the time",
  "thank you for taking the time", "it means the world", "means a lot to us",
  "we pride ourselves", "top priority", "utmost", "dear ",
];
