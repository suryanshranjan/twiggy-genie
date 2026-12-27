import type { DynamicToolUIPart } from "ai";
import type { Order } from "@/commerce/orders";
import { Bill, type CartView } from "./bill";
import { OrderTracker } from "./order-tracker";

type Data = Record<string, any>; // tool output, already checked against the MCP output schemas

/** One line in plain words about what a tool call did. */
function summarise(tool: string, input: Data, output: Data | undefined): string {
  if (!output) return { search_restaurants: "Searching", get_menu: "Reading the menu", add_to_cart: "Updating the cart", preview_order: "Checking the order", place_order: "Placing the order" }[tool] ?? "Working";
  if (output.error) return output.message;
  switch (tool) {
    case "search_restaurants": {
      input = output.applied_filters; // what was enforced, including limits the code added
      const filters = [
        input.query && `“${input.query}”`, input.without_words && `not ${input.without_words}`, input.cuisine, output.applied_rules.diet !== "nonveg" && output.applied_rules.diet, input.max_price && `up to ₹${input.max_price}`,
        input.max_eta_minutes && `within ${input.max_eta_minutes} min`, input.min_spice && `spice ${input.min_spice}+`, input.max_spice !== undefined && `spice up to ${input.max_spice}`,
        output.applied_rules.allergens.length > 0 && `no ${output.applied_rules.allergens.join(", ").replace(/_/g, " ")}`,
      ].filter(Boolean).join(", ");
      const hidden = output.hidden_for_safety.by_allergen + output.hidden_for_safety.by_diet;
      return `Searched ${filters || output.city}: ${output.total_restaurants} restaurants${hidden ? `, ${hidden} unsafe dishes left out` : ""}`;
    }
    case "get_menu": return `Read the menu of ${output.restaurant.name}`;
    case "add_to_cart": return `Cart updated: ₹${output.total}`;
    case "view_cart": return "Looked at the cart";
    case "preview_order": return "Checked diet, allergens, price and time";
    case "place_order": return output.status === "PLACED" ? "Order placed" : "Needs a second yes";
    case "track_order": return `Checked order ${output.order_id}`;
    case "cancel_order": return `Cancelled order ${output.order_id}`;
    default: return tool;
  }
}

/** A tool call in the chat: a line anyone can read, with the raw call one click away. */
export function ToolStep({ part, latest, onAnswer }: { part: DynamicToolUIPart; latest: boolean; onAnswer: (text: string) => void }) {
  const input = (part.input ?? {}) as Data;
  const output = part.state === "output-available" ? (part.output as Data) : undefined;
  const failed = part.state === "output-error" || Boolean(output?.error);
  const ok = output && !output.error;
  return (
    <>
      <details className={`step ${failed ? "failed" : output ? "done" : "running"}`}>
        <summary>{part.state === "output-error" ? "This step failed" : summarise(part.toolName, input, output)}</summary>
        <pre>{part.toolName}({JSON.stringify(input, null, 2)}){output && `\n→ ${JSON.stringify(output, null, 2).slice(0, 4000)}`}</pre>
      </details>
      {ok && part.toolName === "preview_order" && (
        <Bill cart={output as CartView} address={output.delivery_address}>
          {output.needs_second_confirmation && <p className="note">{output.second_confirmation_reasons.join(" ")} You will be asked twice.</p>}
          {latest && <Answer onAnswer={onAnswer} />}
        </Bill>
      )}
      {ok && part.toolName === "place_order" && output.status === "NEEDS_SECOND_CONFIRMATION" && latest && (
        <div className="bill"><p className="total"><span>Still want this?</span><span>₹{output.total}</span></p><Answer onAnswer={onAnswer} /></div>
      )}
      {ok && part.toolName === "place_order" && output.status === "PLACED" && <OrderTracker orderId={output.order_id} />}
      {ok && part.toolName === "track_order" && <OrderTracker orderId={(output as Order).order_id} />}
    </>
  );
}

const Answer = ({ onAnswer }: { onAnswer: (text: string) => void }) => (
  <div className="answer">
    <button className="primary" onClick={() => onAnswer("Yes, place the order")}>Yes, place the order</button>
    <button onClick={() => onAnswer("Not yet, I want to change something")}>Change something</button>
  </div>
);
