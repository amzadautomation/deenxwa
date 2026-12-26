/**
 * Ready-made flows offered on the Flows page ("Templates").
 * Every step uses a node type the backend engine runs. Links, emails and
 * prices are examples (example.com) — replace them after creating the flow.
 */
import { tidy, type FlowEdgeJson, type FlowNodeJson } from "./flow-io";
import type { NodeData } from "./node-defs";

export interface FlowTemplate {
  id: string;
  name: string;
  description: string;
  highlights: string[];
  nodes: FlowNodeJson[];
  edges: FlowEdgeJson[];
}

type Step = [id: string, type: string, data: NodeData];
type Link = [source: string, handle: string, target: string];

function build(steps: Step[], links: Link[]): { nodes: FlowNodeJson[]; edges: FlowEdgeJson[] } {
  const nodes: FlowNodeJson[] = steps.map(([id, type, data]) => ({ id, type, position: { x: 0, y: 0 }, data }));
  const edges: FlowEdgeJson[] = links.map(([source, sourceHandle, target]) => ({
    id: `e_${source}_${sourceHandle}_${target}`, source, sourceHandle, target,
  }));
  return { nodes: tidy(nodes, edges), edges };
}

const rows = (...items: [string, string][]) => [{ title: "Options", rows: items.map(([title, description]) => ({ title, description })) }];

/* 1 — Sales: product menu → quantity → total → order ─────────────────── */
const sales = build(
  [
    ["t", "keyword_trigger", { keywords_raw: "hi, hello, price, buy, order", match_type: "contains" }],
    ["welcome", "send_text", { message: "Hi {{contact_name}} 👋 Welcome to our store! Let's find the right product for you." }],
    ["menu", "send_list", { title: "Our products", description: "Choose a product to see the price and order on WhatsApp.",
      sections: rows(["Starter Pack", "₹999"], ["Pro Pack", "₹1,499"], ["Premium Pack", "₹2,499"]) }],
    ["p1", "save_variable", { variable_name: "price", value: "999" }],
    ["p2", "save_variable", { variable_name: "price", value: "1499" }],
    ["p3", "save_variable", { variable_name: "price", value: "2499" }],
    ["qty", "ask_number", { question: "How many {{_list_choice}} would you like? (1–50)", variable_name: "quantity", min: 1, max: 50, validate: "on", max_retries: 2 }],
    ["total", "calculate", { left: "{{quantity}}", operator: "*", right: "{{price}}", variable_name: "total", decimals: 0 }],
    ["confirm", "send_buttons", { message: "Your order:\n{{quantity}} × {{_list_choice}} = ₹{{total}}\n\nShall we confirm it?", button_1: "Confirm order", button_2: "Change product", button_3: "Talk to sales" }],
    ["name", "ask_name", { question: "Great choice! What's your full name?", variable_name: "contact_name" }],
    ["address", "ask_question", { question: "Please send your delivery address with PIN code.", variable_name: "address" }],
    ["contact", "update_contact", { name: "{{contact_name}}", status: "qualified" }],
    ["field", "set_contact_attribute", { key: "last_order", value: "{{quantity}} × {{_list_choice}} = ₹{{total}}" }],
    ["tag", "add_tag", { tag_name: "Order placed" }],
    ["note", "add_note", { note: "New order: {{quantity}} × {{_list_choice}} = ₹{{total}}\nAddress: {{address}}" }],
    ["alert", "notify_email", { to: "sales@example.com", subject: "New WhatsApp order from {{contact_name}}", body: "Order: {{quantity}} × {{_list_choice}} = ₹{{total}}\nPhone: {{contact_phone}}\nAddress: {{address}}" }],
    ["pay", "send_cta_url", { message: "Thanks {{contact_name}}! Complete your payment of ₹{{total}} here:", button_text: "Pay now", url: "https://example.com/pay?amount={{total}}" }],
    ["done", "end_flow", { completion_message: "Our team will confirm your order shortly. 🙏" }],
    ["hours", "business_hours", { days_raw: "Mon, Tue, Wed, Thu, Fri, Sat", start_time: "09:00", end_time: "19:00", utc_offset: "+05:30" }],
    ["agent", "assign_agent", { strategy: "least_busy" }],
    ["agentMsg", "end_flow", { completion_message: "A sales expert will reply here in a few minutes." }],
    ["closed", "update_conversation", { priority: "high", status: "" }],
    ["closedMsg", "end_flow", { completion_message: "We're closed right now (Mon–Sat, 9 AM–7 PM). We'll reply first thing when we open." }],
    ["human", "transfer_chat", { team: "Sales" }],
    ["humanMsg", "end_flow", { completion_message: "Let me connect you with our team." }],
  ],
  [
    ["t", "default", "welcome"], ["welcome", "default", "menu"],
    ["menu", "row_1", "p1"], ["menu", "row_2", "p2"], ["menu", "row_3", "p3"], ["menu", "default", "human"],
    ["p1", "default", "qty"], ["p2", "default", "qty"], ["p3", "default", "qty"],
    ["qty", "default", "total"], ["qty", "invalid", "human"],
    ["total", "success", "confirm"], ["total", "error", "human"],
    ["confirm", "button_1", "name"], ["confirm", "button_2", "menu"], ["confirm", "button_3", "hours"],
    ["name", "default", "address"], ["address", "default", "contact"], ["contact", "default", "field"],
    ["field", "default", "tag"], ["tag", "default", "note"], ["note", "default", "alert"],
    ["alert", "default", "pay"], ["pay", "default", "done"],
    ["hours", "open", "agent"], ["agent", "default", "agentMsg"],
    ["hours", "closed", "closed"], ["closed", "default", "closedMsg"],
    ["human", "default", "humanMsg"],
  ],
);

/* 2 — Lead qualification & demo booking ─────────────────────────────── */
const leads = build(
  [
    ["t", "keyword_trigger", { keywords_raw: "demo, enquiry, inquiry, info, details", match_type: "contains" }],
    ["choice", "send_buttons", { message: "Hi {{contact_name}}! What would you like to do?", button_1: "See pricing", button_2: "Book a demo", button_3: "Talk to us" }],
    ["price", "send_text", { message: "Our plans start at ₹999/month. Every plan includes the shared inbox, campaigns and chatbot." }],
    ["budget", "ask_question", { question: "What monthly budget do you have in mind?", variable_name: "budget" }],
    ["budgetField", "set_contact_attribute", { key: "budget", value: "{{budget}}" }],
    ["name", "ask_name", { question: "What's your full name?", variable_name: "contact_name" }],
    ["clean", "format_text", { text: "{{contact_name}}", operation: "capitalize", variable_name: "contact_name" }],
    ["email", "ask_email", { question: "Thanks {{contact_name}}! What's your work email?", variable_name: "email", validate: "on", max_retries: 2 }],
    ["date", "ask_date", { question: "Which date suits you for a 20-minute demo? (DD/MM/YYYY)", variable_name: "demo_date", validate: "on", max_retries: 2 }],
    ["contact", "update_contact", { name: "{{contact_name}}", email: "{{email}}", status: "qualified" }],
    ["tag", "add_tag", { tag_name: "Demo booked" }],
    ["when", "get_datetime", { format: "%d/%m/%Y %H:%M", utc_offset: "+05:30", variable_name: "requested_at" }],
    ["note", "add_note", { note: "Demo request from {{contact_name}} ({{email}}) for {{demo_date}}. Budget: {{budget}}. Asked at {{requested_at}}." }],
    ["alert", "notify_email", { to: "sales@example.com", subject: "Demo booked: {{contact_name}} on {{demo_date}}", body: "Name: {{contact_name}}\nEmail: {{email}}\nPhone: {{contact_phone}}\nDate: {{demo_date}}\nBudget: {{budget}}" }],
    ["done", "end_flow", { completion_message: "You're booked, {{contact_name}}! ✅ We'll send the meeting link to {{email}} before {{demo_date}}." }],
    ["badEmail", "transfer_chat", { team: "Sales" }],
    ["badEmailMsg", "end_flow", { completion_message: "No problem — someone from our team will help you here." }],
    ["human", "assign_agent", { strategy: "least_busy" }],
    ["humanPri", "update_conversation", { priority: "medium", status: "" }],
    ["humanMsg", "end_flow", { completion_message: "Connecting you with our team now." }],
  ],
  [
    ["t", "default", "choice"],
    ["choice", "button_1", "price"], ["choice", "button_2", "name"], ["choice", "button_3", "human"],
    ["price", "default", "budget"], ["budget", "default", "budgetField"], ["budgetField", "default", "name"],
    ["name", "default", "clean"], ["clean", "default", "email"],
    ["email", "default", "date"], ["email", "invalid", "badEmail"], ["badEmail", "default", "badEmailMsg"],
    ["date", "default", "contact"], ["date", "invalid", "contact"],
    ["contact", "default", "tag"], ["tag", "default", "when"], ["when", "default", "note"],
    ["note", "default", "alert"], ["alert", "default", "done"],
    ["human", "default", "humanPri"], ["humanPri", "default", "humanMsg"],
  ],
);

/* 3 — Customer support & FAQ ────────────────────────────────────────── */
const support = build(
  [
    ["t", "keyword_trigger", { keywords_raw: "help, support, issue, problem, complaint", match_type: "contains" }],
    ["hours", "business_hours", { days_raw: "Mon, Tue, Wed, Thu, Fri, Sat", start_time: "09:00", end_time: "18:00", utc_offset: "+05:30" }],
    ["menu", "send_list", { title: "How can we help?", description: "Pick a topic below.",
      sections: rows(["Order status", "Track an order"], ["Returns & refunds", "Start a return"], ["Store location", "Find us on the map"], ["Talk to an agent", "Chat with a person"]) }],
    ["orderId", "ask_question", { question: "Please send your order number (for example 10234).", variable_name: "order_id" }],
    ["lookup", "api_request", { method: "GET", url: "https://example.com/api/orders/{{order_id}}", body: "", save_response_variable: "order_info" }],
    ["orderOk", "send_text", { message: "Here is the latest update for order {{order_id}}:\n{{order_info}}" }],
    ["orderEnd", "end_flow", { completion_message: "Anything else? Just type “help”." }],
    ["orderFail", "send_text", { message: "We couldn't fetch order {{order_id}} automatically. A team member will check it for you." }],
    ["policy", "send_text", { message: "You can return any item within 7 days of delivery. Refunds reach your account in 5–7 working days." }],
    ["startReturn", "send_buttons", { message: "Would you like to start a return now?", button_1: "Yes, start", button_2: "No, thanks" }],
    ["photo", "ask_file", { question: "Please send a photo of the product you want to return.", variable_name: "return_photo", validate: "on", max_retries: 2 }],
    ["returnTag", "add_tag", { tag_name: "Return request" }],
    ["returnNote", "add_note", { note: "Return requested. Photo: {{return_photo}}" }],
    ["returnPri", "update_conversation", { priority: "high", status: "" }],
    ["returnEnd", "end_flow", { completion_message: "Thanks! We've started your return and will reply within 24 hours." }],
    ["noReturn", "end_flow", { completion_message: "No problem. Type “help” anytime." }],
    ["map", "send_location", { name: "Our store", address: "Connaught Place, New Delhi", latitude: "28.6315", longitude: "77.2167" }],
    ["mapEnd", "end_flow", { completion_message: "Open Mon–Sat, 9 AM–6 PM. See you soon!" }],
    ["agent", "assign_agent", { strategy: "least_busy" }],
    ["agentEnd", "end_flow", { completion_message: "An agent will reply here shortly." }],
    ["retry", "send_text", { message: "Please tap “Choose” and pick one of the options." }],
    ["offline", "ask_question", { question: "We're offline now (Mon–Sat, 9 AM–6 PM). Tell us your issue and we'll reply when we open.", variable_name: "issue" }],
    ["offlineNote", "add_note", { note: "Received after hours: {{issue}}" }],
    ["offlinePri", "update_conversation", { priority: "medium", status: "" }],
    ["offlineEnd", "end_flow", { completion_message: "Got it — we'll get back to you first thing tomorrow." }],
  ],
  [
    ["t", "default", "hours"], ["hours", "open", "menu"], ["hours", "closed", "offline"],
    ["menu", "row_1", "orderId"], ["menu", "row_2", "policy"], ["menu", "row_3", "map"], ["menu", "row_4", "agent"], ["menu", "default", "retry"],
    ["retry", "default", "menu"],
    ["orderId", "default", "lookup"], ["lookup", "success", "orderOk"], ["orderOk", "default", "orderEnd"],
    ["lookup", "error", "orderFail"], ["orderFail", "default", "agent"],
    ["policy", "default", "startReturn"], ["startReturn", "button_1", "photo"], ["startReturn", "button_2", "noReturn"],
    ["photo", "default", "returnTag"], ["photo", "invalid", "agent"],
    ["returnTag", "default", "returnNote"], ["returnNote", "default", "returnPri"], ["returnPri", "default", "returnEnd"],
    ["map", "default", "mapEnd"], ["agent", "default", "agentEnd"],
    ["offline", "default", "offlineNote"], ["offlineNote", "default", "offlinePri"], ["offlinePri", "default", "offlineEnd"],
  ],
);

/* 4 — Offers with A/B test, interest routing and opt-out ────────────── */
const offers = build(
  [
    ["t", "keyword_trigger", { keywords_raw: "offer, offers, deal, discount, sale", match_type: "contains" }],
    ["find", "find_record", { table: "contacts", conditions: "{\"phone\": \"{{contact_phone}}\"}" }],
    ["first", "format_text", { text: "{{_record_name}}", operation: "first_word", variable_name: "first_name" }],
    ["newContact", "create_contact", { phone: "{{contact_phone}}", name: "{{contact_name}}" }],
    ["fallbackName", "save_variable", { variable_name: "first_name", value: "there" }],
    ["split", "random_split", { percent_a: 50 }],
    ["offerA", "send_image", { image_url: "https://example.com/offer-banner.jpg", caption: "Hi {{first_name}}! 🎉 Flat 20% off today only." }],
    ["offerB", "send_text", { message: "Hi {{first_name}}! 🎉 Buy 2, get 1 free — today only." }],
    ["pause", "delay", { seconds: 2 }],
    ["ask", "send_buttons", { message: "Interested in this offer?", button_1: "Yes, show me", button_2: "Not now", button_3: "Stop offers" }],
    ["yesTag", "add_tag", { tag_name: "Offer interested" }],
    ["untag", "remove_tag", { tag_name: "Cold lead" }],
    ["variant", "set_contact_attribute", { key: "offer_variant", value: "{{_split}}" }],
    ["claim", "send_cta_url", { message: "Here's your offer page — the discount is applied automatically.", button_text: "Claim offer", url: "https://example.com/offers?v={{_split}}" }],
    ["claimEnd", "end_flow", { completion_message: "" }],
    ["later", "send_text", { message: "No problem! Which product are you looking for? Reply: shoes, bags or watches." }],
    ["wait", "wait_for_reply", { variable_name: "interest" }],
    ["route", "switch", { variable: "interest", cases_raw: "shoes, bags, watches", match: "contains" }],
    ["shoes", "send_text", { message: "👟 Our best-selling shoes start at ₹1,299." }],
    ["bags", "send_text", { message: "👜 Our new bags collection starts at ₹899." }],
    ["watches", "send_text", { message: "⌚ Smart watches from ₹2,499 with 1-year warranty." }],
    ["interestField", "set_contact_attribute", { key: "interest", value: "{{interest}}" }],
    ["clear", "delete_variable", { variable_name: "interest" }],
    ["interestEnd", "end_flow", { completion_message: "Reply “buy” anytime to order on WhatsApp." }],
    ["other", "transfer_chat", { team: "Sales" }],
    ["otherEnd", "end_flow", { completion_message: "Let me get a team member to help you." }],
    ["optOut", "subscription", { action: "opt_out" }],
    ["optOutEnd", "end_flow", { completion_message: "Done — you won't receive offers any more. Reply START to subscribe again." }],
  ],
  [
    ["t", "default", "find"], ["find", "found", "first"], ["find", "not_found", "newContact"],
    ["newContact", "default", "fallbackName"], ["fallbackName", "default", "split"], ["first", "default", "split"],
    ["split", "a", "offerA"], ["split", "b", "offerB"], ["offerA", "default", "pause"], ["offerB", "default", "pause"],
    ["pause", "default", "ask"],
    ["ask", "button_1", "yesTag"], ["ask", "button_2", "later"], ["ask", "button_3", "optOut"],
    ["yesTag", "default", "untag"], ["untag", "default", "variant"], ["variant", "default", "claim"], ["claim", "default", "claimEnd"],
    ["later", "default", "wait"], ["wait", "default", "route"],
    ["route", "case_1", "shoes"], ["route", "case_2", "bags"], ["route", "case_3", "watches"], ["route", "other", "other"],
    ["shoes", "default", "interestField"], ["bags", "default", "interestField"], ["watches", "default", "interestField"],
    ["interestField", "default", "clear"], ["clear", "default", "interestEnd"],
    ["other", "default", "otherEnd"], ["optOut", "default", "optOutEnd"],
  ],
);

export const FLOW_TEMPLATES: FlowTemplate[] = [
  { id: "sales", name: "Sales: product menu & order", description: "Show products, ask the quantity, calculate the total, collect the address, alert the team and send a payment link.",
    highlights: ["List menu with a path per product", "Quantity check + total", "Payment link button", "Sales handover in business hours"], ...sales },
  { id: "leads", name: "Lead qualification & demo booking", description: "Answer pricing questions, capture budget, name, email and a demo date, then tag the lead and alert sales.",
    highlights: ["Email & date checking", "Custom fields (budget)", "Team email alert", "Internal note in the Inbox"], ...leads },
  { id: "support", name: "Customer support & FAQ", description: "Route by topic: order status from your API, returns with a photo, store location, or a live agent. Takes messages after hours.",
    highlights: ["Business hours", "Order lookup via API", "Ask for a photo", "Send location"], ...support },
  { id: "offers", name: "Offers with A/B test & opt-out", description: "Greet by first name, A/B test two offers, route interest by keyword and let people opt out of offers.",
    highlights: ["Random split A/B", "Switch on a reply", "Link button", "Opt-out step"], ...offers },
];
