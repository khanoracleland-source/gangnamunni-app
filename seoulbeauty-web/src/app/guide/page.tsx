import type { Metadata } from "next";
import Guide from "@/components/Guide";

export const metadata: Metadata = {
  title: "이용 가이드",
  description: "피부과·성형외과 미용시술 가격을 병원별로 한눈에 비교하는 서울미녀 이용 가이드입니다.",
};

export default function Page() { return <Guide />; }
