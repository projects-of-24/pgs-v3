import { Bebas_Neue, Roboto } from "next/font/google";

/** The sign-in screens' two families (src/features/login/login.css reads the variables). */
export const loginRoboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"], display: "swap", variable: "--login-roboto" });
export const loginBebas = Bebas_Neue({ subsets: ["latin"], weight: "400", display: "swap", variable: "--login-bebas" });
export const loginFontClass = `${loginRoboto.variable} ${loginBebas.variable}`;
