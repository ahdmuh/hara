import ali from "../assets/team/Ali.webp";
import jaden from "../assets/team/Jaden.webp";
import matthew from "../assets/team/Matthew.webp";
import muhammad from "../assets/team/Muhammad.webp";
import rohan from "../assets/team/Rohan.webp";
import wilson from "../assets/team/Wilson.webp";
import Reveal, { RevealItem } from "../ui/Reveal";
import styles from "./Team.module.css";

const PEOPLE = [
    { name: "Muhammad Ahmed", photo: muhammad, role: "Project Manager" },
    { name: "Matthew Roxas", photo: matthew, role: "Software Lead" },
    { name: "Wilson Zheng", photo: wilson, role: "Data and Integration Lead" },
    { name: "Jaden Destine", photo: jaden, role: "Mechanical Lead" },
    { name: "Rohan Jackson", photo: rohan, role: "Electronics and Mechanical System Integration Lead" },
    { name: "Ali Zaidi", photo: ali, role: "Controls Systems Integration Lead" },
];

export default function Team()
{
    return (
        <section className={styles.team} id="team">
            <Reveal className={styles.head}>
                <h2>The Team</h2>
            </Reveal>
            <Reveal as="ul" className={styles.people} group>
                {PEOPLE.map(person => (
                    <RevealItem as="li" key={person.name} className={styles.person}>
                        <img className={styles.avatar} src={person.photo} alt="" width={64} height={64} loading="lazy" decoding="async" />
                        <span className={styles.who}>
                            <strong>{person.name}</strong>
                            <span>{person.role}</span>
                        </span>
                    </RevealItem>
                ))}
            </Reveal>
        </section>
    );
}
