/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from "../config/firebase.config";

/** 시작일(외박은 첫 외박일)이 date(YYYY-MM-DD)인 출타 기록 */
export async function getMovementsStartingOn(date: string): Promise<any[]> {
    const snap = await db.collection("movements").where("startDate", "==", date).get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}
