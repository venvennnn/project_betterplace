import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import JourneyLanding from "@/components/landing/JourneyLanding";

const heading = Bricolage_Grotesque({ subsets: ["latin"], weight: "800", variable: "--story-heading" });
const body = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--story-body" });

export default function LandingPage() {
  return <JourneyLanding fontClassName={`${heading.variable} ${body.variable}`} />;
}
